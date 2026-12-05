// The sample course the site template installs (PRD 99, part A): "Zero to
// One Growth for Challenger Brands", three modules of short lessons, each a
// page in the course's folder. The first module is a free preview; the
// rest is included with Pro. Its ids start with `sample_`, like the other
// sample content, and its teacher is the template's sample author.
import {
  type CourseAccess,
  type CourseFollowUp,
  type LessonChapter,
  lessonSlug,
  sampleCourseId,
} from "../courses.js";
import type { PageContent } from "../pages.js";
import { buildContent } from "./build.js";
import { sampleCourseCopy } from "./course-copy.js";
import { img } from "./pages/common.js";
import { section, sx } from "./presets/kit.js";

export type SampleCourseLesson = {
  id: string;
  name: string;
  slug: string;
  title: string;
  description: string;
  minutes: number;
  preview: boolean;
  /** What its clip says, one caption a line (part B2). */
  narration: string[];
  /** Its video's chapters (PRD 128); only the video lesson has any. */
  chapters: LessonChapter[];
  content: PageContent;
};
export type SampleCourseModule = {
  id: string;
  title: string;
  lessons: SampleCourseLesson[];
};

/**
 * A sample lesson's clip (part B2): the demo key its Video block names, so
 * the clip recorded for it (apps/web/tests/demos, `lessonRecipes`) plays
 * there once it's published. Until then the lesson's poster shows.
 */
export const sampleLessonClip = (name: string) => `course-${name}`;

/**
 * The free lesson that shows the lesson player (PRD 128): the first one,
 * playing the courses feature's clip from the media library instead of a
 * clip of its own, with a chapter at each of the clip's scenes (its
 * captions' times, demos/published.json). A visitor gets the controls,
 * Listen, the chapters and `?t=` links on it, and its VideoObject lists
 * the chapters. Until the clip is in the site's library the lesson's
 * poster stands in, as for the other lessons. The site patch gives it to a
 * running site whose lesson is still as it was added
 * (`installSampleLessonVideo`).
 */
export const sampleVideoLesson = {
  id: `${sampleCourseId}_m1_l1`,
  demo: "courses",
  title: "A quick tour of the course",
  chapters: [
    { at: 0, title: "The course page" },
    { at: 4, title: "The syllabus and its free lessons" },
    { at: 8, title: "A lesson in the player" },
    { at: 10, title: "The lessons beside it" },
    { at: 13, title: "On to the next lesson" },
  ] satisfies LessonChapter[],
} as const;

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
  level: null,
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
      const id = `${sampleCourseId}_m${m + 1}_l${l + 1}`;
      const video = id === sampleVideoLesson.id ? sampleVideoLesson : null;
      return {
        id,
        name: lesson.slug,
        slug: lessonSlug(slug, lesson.slug),
        title: lesson.title,
        description: lesson.description,
        minutes: lesson.minutes,
        // The first module is free to anyone.
        preview: m === 0,
        narration: lesson.narration,
        chapters: video ? [...video.chapters] : [],
        content: buildContent([
          // The lesson's clip (part B2), its poster until it's recorded;
          // the video lesson's is the courses feature's clip.
          section({ name: "Clip", style: sx({ paddingBottom: 24 }) }, [
            {
              block: "VideoEmbed",
              name: video ? "Lesson video" : "Lesson clip",
              props: {
                demo: video?.demo ?? sampleLessonClip(lesson.slug),
                ratio: "16 / 9",
                title: video?.title ?? lesson.title,
                poster: { src: poster.src, alt: poster.alt },
                style: sx({ width: "100%", borderRadius: "var(--radius-m)" }),
              },
            },
          ]),
          {
            block: "Article",
            name: "Lesson",
            props: {
              kicker: `Module ${m + 1} · Lesson ${l + 1}`,
              title: lesson.title,
              lead: lesson.lead,
              markdown: lesson.markdown,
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
  // Finishing it earns a certificate of completion (part B2).
  certificates: true,
  access,
  // The template's sample author (answers library).
  teacher: "sam-rivera",
  modules,
};
export type SampleCourse = typeof sampleCourse;
