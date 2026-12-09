import { z } from "zod";
import type { CourseProgress, PublicCourse } from "./courses.js";

/**
 * Saving a course for offline (PRD 137): a member saves a module or a whole
 * course to their phone, opens its lessons with no connection and has their
 * progress sent once they're back online.
 */

/** The Cache API cache that holds every save's files and copies. */
export const offlineCacheName = "offline-courses";
/** The IndexedDB database that holds the saves and the queue. */
export const offlineDbName = "offline-courses";

const megabyte = 1024 * 1024;
/** At most this much video in one save; the rest is left out. */
export const offlineVideoCap = 500 * megabyte;
/** From this much video up, the save sheet says to save on Wi-Fi. */
export const offlineVideoWarning = 100 * megabyte;
/** A save is checked against the server's plan at most this often. */
export const offlineRefreshMs = 6 * 60 * 60 * 1000;
/** A save must fit in this share of the space the browser says is left. */
export const offlineSpaceShare = 0.9;

export const offlinePlanLessonSchema = z.object({
  id: z.string(),
  moduleId: z.string(),
  title: z.string(),
  path: z.string(),
  // When its page was last published: a save whose copy is older fetches
  // it again.
  version: z.string(),
  // The form of the quiz that completes it, when it has one open to them.
  quiz: z.string().nullable(),
});
export type OfflinePlanLesson = z.infer<typeof offlinePlanLessonSchema>;

export const offlinePlanSchema = z.object({
  course: z.object({
    id: z.string(),
    slug: z.string(),
    title: z.string(),
    path: z.string(),
  }),
  // The module saved, or null for the whole course.
  module: z.object({ id: z.string(), title: z.string() }).nullable(),
  // Changes when the course's outline does (a lesson added, renamed,
  // moved or removed), so every saved copy's syllabus is fetched again.
  outline: z.string(),
  // The published lessons open to them now, in order.
  lessons: z.array(offlinePlanLessonSchema),
  // Lessons still on a timer for them: never saved, listed with when they
  // open (null when that isn't known yet).
  timed: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      opensAt: z.string().nullable(),
    }),
  ),
});
export type OfflinePlan = z.infer<typeof offlinePlanSchema>;

export const offlinePlanQuerySchema = z.object({
  module: z.string().min(1).max(200).optional(),
});

/**
 * The lessons a member may save from a course, or one module of it: every
 * published lesson whose timer has opened for them, with its quiz when one
 * completes it; lessons still timed are listed apart, never saved. Null
 * when the module isn't in the course. The caller has checked the course is
 * open to them.
 */
export function offlineLessonsOf(
  course: Pick<PublicCourse, "modules">,
  progress: Pick<CourseProgress, "opensAt" | "quizzes">,
  moduleId?: string,
): {
  module: { id: string; title: string } | null;
  lessons: Omit<OfflinePlanLesson, "version">[];
  timed: OfflinePlan["timed"];
} | null {
  const modules = moduleId
    ? course.modules.filter((module) => module.id === moduleId)
    : course.modules;
  if (moduleId && modules.length === 0) return null;
  const opensAt = progress.opensAt ?? {};
  const quizzes = progress.quizzes ?? {};
  const lessons: Omit<OfflinePlanLesson, "version">[] = [];
  const timed: OfflinePlan["timed"] = [];
  for (const module of modules)
    for (const lesson of module.lessons) {
      if (lesson.id in opensAt) {
        timed.push({
          id: lesson.id,
          title: lesson.title,
          opensAt: opensAt[lesson.id] ?? null,
        });
        continue;
      }
      lessons.push({
        id: lesson.id,
        moduleId: module.id,
        title: lesson.title,
        path: lesson.path,
        quiz:
          lesson.completeWhen === "quiz" ? (quizzes[lesson.id] ?? null) : null,
      });
    }
  const [only] = modules;
  return {
    module: moduleId && only ? { id: only.id, title: only.title } : null,
    lessons,
    timed,
  };
}

/**
 * A short fingerprint of a course's outline (its modules and lessons, their
 * titles, addresses and timers), so a save knows when its copies' syllabus
 * is out of date.
 */
export function outlineVersion(course: Pick<PublicCourse, "modules">): string {
  const text = JSON.stringify(
    course.modules.map((module) => [
      module.id,
      module.title,
      module.lessons.map((lesson) => [
        lesson.id,
        lesson.title,
        lesson.path,
        lesson.minutes,
        lesson.preview,
        lesson.release ?? null,
        lesson.completeWhen ?? null,
      ]),
    ]),
  );
  // FNV-1a, 32 bits: enough to tell one outline from the next.
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}
