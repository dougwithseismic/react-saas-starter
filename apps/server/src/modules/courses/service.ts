/**
 * Courses service coordinator and public facade (PRD 99, parts A, B1, B2,
 * C1, C2; PRD 128; PRD 135; PRD 137; PRD 156, parts C1 & C2).
 *
 * Composes the domain sub-modules (`shared`, `access`, `sample-install`,
 * `public`, `cohorts`, `catalog`, `lessons`, `progress`, `learner`) and
 * re-exports every public helper and type so external callers depend only on
 * `modules/courses/service.js`.
 */
import type { Database } from "@repo/db";
import { createCourseCatalog } from "./catalog.js";
import { createCourseCohorts } from "./cohorts.js";
import { createCourseLearner } from "./learner.js";
import { createCourseLessons } from "./lessons.js";
import { createCourseProgress } from "./progress.js";
import { createCoursePublic } from "./public.js";
import { type CoursesDeps, createCoursesRuntime } from "./shared.js";

export {
  courseClocks,
  courseGrants,
  courseOrderGrants,
  viewerOf,
} from "./access.js";
export {
  installSampleCourse,
  removeSampleCourse,
} from "./sample-install.js";
export {
  finishedEvery,
  freeCourseSlug,
  freeSlug,
  lessonArticle,
  lessonStarter,
} from "./shared.js";

export function createCourses(db: Database, deps: CoursesDeps) {
  const runtime = createCoursesRuntime(db, deps);
  const coursePublic = createCoursePublic(runtime);
  const courseCohorts = createCourseCohorts(runtime, coursePublic);
  const catalog = createCourseCatalog(runtime, courseCohorts);
  const courseLessons = createCourseLessons(runtime, catalog);
  const courseProgress = createCourseProgress(runtime, coursePublic);
  const learner = createCourseLearner(runtime, coursePublic, courseProgress);

  return {
    lessons: runtime.lessons,
    designs: runtime.designs,
    lessonReleased: courseProgress.lessonReleased,
    list: catalog.list,
    get: catalog.get,
    create: catalog.create,
    update: catalog.update,
    remove: catalog.remove,
    setOutline: catalog.setOutline,
    addLesson: courseLessons.addLesson,
    updateLesson: courseLessons.updateLesson,
    removeLesson: courseLessons.removeLesson,
    installSample: catalog.installSample,
    pageLesson: courseLessons.pageLesson,
    site: coursePublic.site,
    lessonContext: coursePublic.lessonContext,
    redirectMap: coursePublic.redirectMap,
    pageItems: coursePublic.pageItems,
    hidden: coursePublic.hidden,
    published: coursePublic.published,
    catalogue: coursePublic.catalogue,
    progress: courseProgress.progress,
    offlinePlan: courseProgress.offlinePlan,
    certificate: courseProgress.certificate,
    publicCertificate: courseProgress.publicCertificate,
    funnel: coursePublic.funnel,
    revenueCsv: coursePublic.revenueCsv,
    open: learner.open,
    saveProgress: learner.saveProgress,
    quizPassed: learner.quizPassed,
    join: learner.join,
    clocksOf: learner.clocksOf,
    quizOpenTo: learner.quizOpenTo,
    moveCohortless: courseCohorts.moveCohortless,
    setReminders: learner.setReminders,
    cohorts: courseCohorts.cohorts,
    createCohort: courseCohorts.createCohort,
    updateCohort: courseCohorts.updateCohort,
    removeCohort: courseCohorts.removeCohort,
    students: courseCohorts.students,
    enrolStudent: courseCohorts.enrolStudent,
    updateStudent: courseCohorts.updateStudent,
    removeStudent: courseCohorts.removeStudent,
    grantsOf: learner.grantsOf,
  };
}

export type Courses = ReturnType<typeof createCourses>;
