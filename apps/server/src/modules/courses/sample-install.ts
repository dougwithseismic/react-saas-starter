/*
 * Sample course installation and removal (PRD 99). Kept separate from
 * `samples.ts` (which patches the sample course's free lesson on existing
 * sites).
 */
import { coursePath, sampleCourse } from "@repo/contracts";
import { and, type Database, eq, inArray, type Transaction } from "@repo/db";
import { recordFirstVersions } from "../pages/versions.js";
import {
  auditLog,
  authors,
  courseLessons,
  courseModules,
  courses,
  pages,
} from "./shared.js";

/**
 * Installs the sample course on a site without courses: its lesson pages
 * (published, each starting its history), the course and its outline.
 * Returns the course's address, or nothing when the site has courses, an
 * admin deleted the sample before, or a page already has one of the
 * lessons' addresses. Runs in the caller's
 * transaction (the template install, the site patch).
 */
export async function installSampleCourse(
  tx: Transaction | Database,
  {
    actorId,
    at = new Date(),
    apply = true,
  }: { actorId: string | null; at?: Date; apply?: boolean },
): Promise<string[]> {
  const [any] = await tx.select({ id: courses.id }).from(courses).limit(1);
  if (any) return [];
  // An admin who deleted it meant it.
  const [deleted] = await tx
    .select({ id: auditLog.id })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.action, "course.deleted"),
        eq(auditLog.targetId, sampleCourse.id),
      ),
    )
    .limit(1);
  if (deleted) return [];
  const lessonsOf = sampleCourse.modules.flatMap((module) => module.lessons);
  const [clash] = await tx
    .select({ id: pages.id })
    .from(pages)
    .where(
      inArray(
        pages.slug,
        lessonsOf.map((lesson) => lesson.slug),
      ),
    )
    .limit(1);
  if (clash) return [];
  const added = [coursePath(sampleCourse.slug)];
  if (!apply) return added;
  const [teacher] = await tx
    .select({ id: authors.id })
    .from(authors)
    .where(eq(authors.slug, sampleCourse.teacher));
  const pageIds = new Map(
    lessonsOf.map((lesson) => [lesson.id, crypto.randomUUID()]),
  );
  const inserted = await tx
    .insert(pages)
    .values(
      lessonsOf.map((lesson) => {
        const copy = {
          title: lesson.title,
          description: lesson.description,
          content: lesson.content,
        };
        return {
          id: pageIds.get(lesson.id) as string,
          slug: lesson.slug,
          ...copy,
          published: copy,
          publishedAt: at,
          updatedBy: actorId,
          createdAt: at,
          updatedAt: at,
        };
      }),
    )
    .returning({
      id: pages.id,
      slug: pages.slug,
      published: pages.published,
    });
  await recordFirstVersions(tx as Transaction, inserted, { actorId, at });
  await tx.insert(courses).values({
    id: sampleCourse.id,
    slug: sampleCourse.slug,
    title: sampleCourse.title,
    summary: sampleCourse.summary,
    about: sampleCourse.about,
    cover: sampleCourse.cover,
    teachers: teacher ? [teacher.id] : [],
    outcomes: sampleCourse.outcomes,
    faq: sampleCourse.faq,
    followUp: sampleCourse.followUp,
    certificates: sampleCourse.certificates,
    status: "published",
    access: sampleCourse.access,
    createdBy: actorId,
    updatedBy: actorId,
    createdAt: at,
    updatedAt: at,
    publishedAt: at,
  });
  await tx.insert(courseModules).values(
    sampleCourse.modules.map((module, position) => ({
      id: module.id,
      courseId: sampleCourse.id,
      title: module.title,
      position,
    })),
  );
  await tx.insert(courseLessons).values(
    sampleCourse.modules.flatMap((module) =>
      module.lessons.map((lesson, position) => ({
        id: lesson.id,
        courseId: sampleCourse.id,
        moduleId: module.id,
        pageId: pageIds.get(lesson.id) as string,
        position,
        preview: lesson.preview,
        minutes: lesson.minutes,
        chapters: lesson.chapters,
      })),
    ),
  );
  return added;
}

/**
 * Removes the sample course and its lesson pages, for the Remove sample
 * content action: only while it's still the sample (its `sample_` id).
 */
export async function removeSampleCourse(tx: Transaction | Database) {
  const lessonPages = await tx
    .select({ id: courseLessons.pageId })
    .from(courseLessons)
    .where(eq(courseLessons.courseId, sampleCourse.id));
  const removed = await tx
    .delete(courses)
    .where(eq(courses.id, sampleCourse.id))
    .returning({ id: courses.id });
  if (lessonPages.length)
    await tx.delete(pages).where(
      inArray(
        pages.id,
        lessonPages.map((page) => page.id),
      ),
    );
  return removed.length;
}
