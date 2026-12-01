// The sample course the site template installs (PRD 99, part A): "Zero to
// One Growth for Challenger Brands", three modules of short lessons, each a
// page in the course's folder. The first module is a free preview; the
// rest is included with Pro. Its ids start with `sample_`, like the other
// sample content, and its teacher is the template's sample author.
import {
  type CourseAccess,
  type CourseFollowUp,
  lessonSlug,
  sampleCourseId,
} from "../courses.js";
import type { PageContent } from "../pages.js";
import { buildContent } from "./build.js";
import { sampleCourseCopy } from "./course-copy.js";
import { img } from "./pages/common.js";

export type SampleCourseLesson = {
  id: string;
  name: string;
  slug: string;
  title: string;
  description: string;
  minutes: number;
  preview: boolean;
  content: PageContent;
};
export type SampleCourseModule = {
  id: string;
  title: string;
  lessons: SampleCourseLesson[];
};

const slug = "zero-to-one-growth";
const cover = img(
  "step-1",
  "A person at a tall window looking out over a city at dusk",
);
const posters = [
  img(
    "consult",
    "A small team around a table, talking through their customers",
  ),
  img("step-2", "Two people at a laptop, one pointing at the screen"),
  img("step-3", "Notes on a wall beside a whiteboard of branching arrows"),
];

const access: CourseAccess = {
  free: false,
  email: false,
  plans: ["pro"],
  feature: null,
};
const followUp: CourseFollowUp = {
  heading: sampleCourseCopy.completion.heading,
  text: sampleCourseCopy.completion.text,
  label: "Go deeper: the full guide",
  href: "/products/fit-for-business",
};

const modules: SampleCourseModule[] = sampleCourseCopy.modules.map(
  (module, m) => ({
    id: `${sampleCourseId}_m${m + 1}`,
    title: module.title,
    lessons: module.lessons.map((lesson, l) => {
      const poster = posters[m] ?? cover;
      return {
        id: `${sampleCourseId}_m${m + 1}_l${l + 1}`,
        name: lesson.slug,
        slug: lessonSlug(slug, lesson.slug),
        title: lesson.title,
        description: lesson.description,
        minutes: lesson.minutes,
        // The first module is free to anyone.
        preview: m === 0,
        content: buildContent([
          {
            block: "Article",
            name: "Lesson",
            props: {
              kicker: `Module ${m + 1} · Lesson ${l + 1}`,
              title: lesson.title,
              lead: lesson.lead,
              markdown: `![${poster.alt}](${poster.src})\n\n${lesson.markdown}`,
              contents: true,
              readingTime: false,
            },
          },
        ]),
      };
    }),
  }),
);

export const sampleCourse = {
  id: sampleCourseId,
  slug,
  title: sampleCourseCopy.title,
  summary: sampleCourseCopy.summary,
  about: sampleCourseCopy.about,
  cover,
  outcomes: sampleCourseCopy.outcomes,
  faq: sampleCourseCopy.faq,
  followUp,
  access,
  // The template's sample author (answers library).
  teacher: "sam-rivera",
  modules,
};
export type SampleCourse = typeof sampleCourse;
