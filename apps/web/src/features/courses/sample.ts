/*
 * What the course blocks show in the editor away from a course's page (a
 * block dropped on an ordinary page, or the Course page with no course to
 * show): the template's sample course, so the design has real words and
 * real counts to work with. Visitors never see it.
 */
import {
  courseTotals,
  type PublicCourse,
  type PublicModule,
  pagePath,
  type SiteCourse,
  sampleCourse,
  templateAnswers,
} from "@repo/contracts";

const modules: PublicModule[] = sampleCourse.modules.map((module) => ({
  id: module.id,
  title: module.title,
  lessons: module.lessons.map((lesson) => ({
    id: lesson.id,
    title: lesson.title,
    path: pagePath(lesson.slug),
    minutes: lesson.minutes,
    preview: lesson.preview,
  })),
}));

const teacher = templateAnswers.authors.find(
  (author) => author.slug === sampleCourse.teacher,
);

export const editorSampleCourse: PublicCourse = {
  id: sampleCourse.id,
  slug: sampleCourse.slug,
  title: sampleCourse.title,
  summary: sampleCourse.summary,
  about: sampleCourse.about,
  cover: sampleCourse.cover,
  teachers: teacher
    ? [
        {
          slug: teacher.slug,
          name: teacher.name,
          role: teacher.role,
          bio: teacher.bio,
          photoUrl: teacher.photoUrl,
          courses: [],
        },
      ]
    : [],
  outcomes: sampleCourse.outcomes,
  faq: sampleCourse.faq,
  followUp: sampleCourse.followUp,
  certificates: sampleCourse.certificates,
  access: sampleCourse.access,
  seoTitle: "",
  seoDescription: "",
  modules,
  totals: courseTotals(modules),
  updatedAt: "2026-12-01T00:00:00.000Z",
};

export const editorSampleSite: SiteCourse = {
  kind: "course",
  course: editorSampleCourse,
};

/**
 * Whether a course is the editor's sample: that very object, since a site
 * can publish its own copy of the template's course, with the same id.
 */
export const isEditorSample = (course: PublicCourse) =>
  course === editorSampleCourse;
