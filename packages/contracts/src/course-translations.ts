// Course translations (PRD 99, part C2), through PRD 54's languages. A
// course's own words (title, summary, about, outcomes, questions, the
// follow-up, module and lesson titles) get a translation per site language,
// a draft until a person publishes it, served at `/<language>/courses/...`.
// The course and list pages' block headings are the system pages' own
// words, translated as pages are (PRD 54); a lesson's body is its page's
// translation. The player's and course page's fixed words ("Mark
// complete", "Next lesson") are the course words: English by default, one
// set per language for the whole site. Agents translate through
// get_course_text and save_course_translation; the server calls no model.

import { z } from "zod";
import { courseLimits, type PublicCourse } from "./courses.js";
import { siteLanguageCodeSchema } from "./languages.js";

/* The course's own words -------------------------------------------------- */

export type CourseTextField = { key: string; label: string; text: string };

type CourseText = {
  title: string;
  summary: string;
  about: string;
  seoTitle: string;
  seoDescription: string;
  outcomes: readonly string[];
  faq: readonly { question: string; answer: string }[];
  followUp: { heading: string; text: string; label: string } | null;
  modules: readonly {
    id: string;
    title: string;
    lessons: readonly { id: string; title: string }[];
  }[];
};

/**
 * A course's words as fields to translate, in the order the course page
 * shows them: keys stay the same while the course does, so a translation
 * follows an edit to one field without losing the others.
 */
export function courseTextFields(course: CourseText): CourseTextField[] {
  const fields: CourseTextField[] = [
    { key: "title", label: "Title", text: course.title },
    { key: "summary", label: "Summary", text: course.summary },
    { key: "about", label: "About (Markdown)", text: course.about },
  ];
  course.outcomes.forEach((text, n) => {
    fields.push({ key: `outcomes.${n}`, label: `Outcome ${n + 1}`, text });
  });
  course.faq.forEach((item, n) => {
    fields.push(
      {
        key: `faq.${n}.question`,
        label: `Question ${n + 1}`,
        text: item.question,
      },
      { key: `faq.${n}.answer`, label: `Answer ${n + 1}`, text: item.answer },
    );
  });
  if (course.followUp)
    fields.push(
      {
        key: "followUp.heading",
        label: "Follow-up heading",
        text: course.followUp.heading,
      },
      {
        key: "followUp.text",
        label: "Follow-up text",
        text: course.followUp.text,
      },
      {
        key: "followUp.label",
        label: "Follow-up button",
        text: course.followUp.label,
      },
    );
  course.modules.forEach((module, m) => {
    fields.push({
      key: `module.${module.id}`,
      label: `Module ${m + 1}`,
      text: module.title,
    });
    module.lessons.forEach((lesson, l) => {
      fields.push({
        key: `lesson.${lesson.id}`,
        label: `Module ${m + 1} · Lesson ${l + 1}`,
        text: lesson.title,
      });
    });
  });
  fields.push(
    { key: "seoTitle", label: "Search title", text: course.seoTitle },
    {
      key: "seoDescription",
      label: "Search description",
      text: course.seoDescription,
    },
  );
  return fields.filter((field) => field.text !== "");
}

/** Each field's longest translation: its original's limit, a little over for longer languages. */
export function courseTextLimit(key: string) {
  const base = key.split(".")[0];
  const limit =
    base === "title"
      ? courseLimits.title
      : base === "summary"
        ? courseLimits.summary
        : base === "about"
          ? courseLimits.about
          : base === "outcomes"
            ? courseLimits.outcome
            : base === "faq"
              ? key.endsWith("question")
                ? courseLimits.question
                : courseLimits.answer
              : base === "followUp"
                ? key.endsWith("text")
                  ? courseLimits.followText
                  : courseLimits.followLabel
                : base === "module"
                  ? courseLimits.moduleTitle
                  : base === "lesson"
                    ? courseLimits.lessonTitle
                    : base === "seoTitle"
                      ? courseLimits.seoTitle
                      : courseLimits.seoDescription;
  return Math.ceil(limit * 1.5);
}

export type CourseTranslationFields = Record<string, string>;

/**
 * The course in a language: each field its translation has, the
 * original's where it has none. Lesson addresses come from `paths`, the
 * lessons whose pages are published in that language; the rest keep the
 * original's.
 */
export function translateCourse(
  course: PublicCourse,
  fields: CourseTranslationFields,
  paths: ReadonlyMap<string, string> = new Map(),
): PublicCourse {
  const pick = (key: string, original: string) => {
    const text = fields[key];
    return typeof text === "string" && text.trim() ? text : original;
  };
  return {
    ...course,
    title: pick("title", course.title),
    summary: pick("summary", course.summary),
    about: pick("about", course.about),
    seoTitle: pick("seoTitle", course.seoTitle),
    seoDescription: pick("seoDescription", course.seoDescription),
    outcomes: course.outcomes.map((text, n) => pick(`outcomes.${n}`, text)),
    faq: course.faq.map((item, n) => ({
      question: pick(`faq.${n}.question`, item.question),
      answer: pick(`faq.${n}.answer`, item.answer),
    })),
    followUp: course.followUp
      ? {
          ...course.followUp,
          heading: pick("followUp.heading", course.followUp.heading),
          text: pick("followUp.text", course.followUp.text),
          label: pick("followUp.label", course.followUp.label),
        }
      : null,
    modules: course.modules.map((module) => ({
      ...module,
      title: pick(`module.${module.id}`, module.title),
      lessons: module.lessons.map((lesson) => ({
        ...lesson,
        title: pick(`lesson.${lesson.id}`, lesson.title),
        path: paths.get(lesson.id) ?? lesson.path,
      })),
    })),
  };
}

/** The original's fields that changed since the translation was made. */
export function outdatedCourseKeys(
  source: CourseTranslationFields,
  original: readonly CourseTextField[],
) {
  return original
    .filter((field) => field.key in source && source[field.key] !== field.text)
    .map((field) => field.key);
}

/* The fixed words ------------------------------------------------------------- */

/**
 * The words the lesson player and the course pages write themselves, in
 * English. `{name}` marks a value filled in where it shows.
 */
export const courseWordDefaults = {
  moduleLesson: "Module {module} · Lesson {lesson}",
  freePreview: "Free preview",
  markComplete: "Mark complete",
  completed: "Completed",
  orPressM: "or press M",
  previousLesson: "Previous lesson",
  nextLesson: "Next lesson",
  lastLesson: "That's the last lesson",
  backToCourse: "Back to the course",
  syllabus: "Syllabus",
  closeSyllabus: "Close the syllabus",
  lessonDone: "Lesson done.",
  lessonDoneLeft: "Lesson done. {left} left.",
  markedNotDone: "Marked as not done.",
  notSaved: "That didn't save. Check your connection and try again.",
  quizPassed: "Quiz passed. Lesson done.",
  previewNote: "This lesson is a free preview.",
  keepGoing: "Enrol to keep going.",
  keepGoingMore: "Enrol to keep going: {count} more.",
  enrol: "Enrol",
  pickedUp: "Picked up where you left off, at {time}.",
  done: "Done",
  notOpenYet: "Not open yet",
  locked: "Locked",
  lessonOne: "{count} lesson",
  lessonMany: "{count} lessons",
  moduleOne: "{count} module",
  moduleMany: "{count} modules",
  progress: "{done} of {total}",
  free: "Free",
  freeWithEmail: "Free with email",
  with: "With {names}",
  alsoTeaches: "Also teaches:",
  noCourses: "No courses yet. Check back soon.",
  comingSoon: "The first lessons are on their way.",
  start: "Start the course",
  continue: "Continue",
  watchAgain: "Watch again",
  enrolled: "You're enrolled.",
  finished: "You've finished this course.",
  openToYou: "This course is open to you.",
  watchFree: "Watch a free lesson: {title}",
  courseComplete: "Course complete",
  youFinished: "You finished {title}",
  progressStays:
    "{progress} done. Your progress stays here whenever you want to come back to a lesson.",
  stayHere: "Stay on this lesson",
  checkBack: "Check back soon.",
  moduleProgress: "{done} of {total} done",
  resumeLesson: "Lesson {number}, {title}",
  resumeFrom: "from {time}",
  includedMinutes: "{time} of lessons",
  includedLessons: "{lessons} in {modules}",
  includedPreviewOne: "{count} free preview lesson, open to anyone",
  includedPreviewMany: "{count} free preview lessons, open to anyone",
  includedCertificate:
    "A certificate of completion when you finish, with a link anyone can check",
  includedPlace:
    "Your place is saved, so you pick up where you left off on any device",
  // The lesson's controls under its video (PRD 128).
  lessonControls: "Lesson controls",
  back15: "Back 15 seconds",
  forward15: "Forward 15 seconds",
  play: "Play",
  pause: "Pause",
  speed: "Speed",
  listen: "Listen",
  listening:
    "Playing as audio: it keeps going with the screen off, and the lock screen has its controls.",
  chapters: "Chapters",
} as const;
export type CourseWordKey = keyof typeof courseWordDefaults;
export type CourseWords = Record<CourseWordKey, string>;
export const courseWordKeys = Object.keys(
  courseWordDefaults,
) as CourseWordKey[];

/** Where each word shows, for the person translating them. */
export const courseWordLabels: Record<CourseWordKey, string> = {
  moduleLesson: "Above a lesson",
  freePreview: "A preview lesson's mark",
  markComplete: "The player's button",
  completed: "The player's button, once done",
  orPressM: "Beside the button",
  previousLesson: "The previous lesson's link",
  nextLesson: "The next lesson's link",
  lastLesson: "After the last lesson",
  backToCourse: "The link back to the course",
  syllabus: "The syllabus",
  closeSyllabus: "Closes the syllabus on a phone",
  lessonDone: "Said when a lesson is done",
  lessonDoneLeft: "Said when a lesson is done, with lessons left",
  markedNotDone: "Said when a lesson is unticked",
  notSaved: "When progress doesn't save",
  quizPassed: "When a quiz is passed",
  previewNote: "Over a preview lesson",
  keepGoing: "Over a preview lesson",
  keepGoingMore: "Over a preview lesson, with how many more",
  enrol: "The enrol link",
  pickedUp: "When a video carries on",
  done: "A done lesson in the syllabus",
  notOpenYet: "A lesson that opens later",
  locked: "A locked lesson",
  lessonOne: "One lesson",
  lessonMany: "Several lessons",
  moduleOne: "One module",
  moduleMany: "Several modules",
  progress: "Progress, like 3 of 9",
  free: "A free course",
  freeWithEmail: "A course free with email",
  with: "The teachers",
  alsoTeaches: "A teacher's other courses",
  noCourses: "The course list, empty",
  comingSoon: "A course with no lessons yet",
  start: "The start button",
  continue: "The continue button",
  watchAgain: "A finished course's button",
  enrolled: "An enrolled learner's note",
  finished: "A finished learner's note",
  openToYou: "A course that's open",
  watchFree: "The free lesson link",
  courseComplete: "Over the course's last lesson done",
  youFinished: "The course done",
  progressStays: "Under it",
  stayHere: "Closes it",
  checkBack: "After a course with no lessons yet",
  moduleProgress: "A module's progress in the syllabus",
  resumeLesson: "Under Continue: the lesson they're on",
  resumeFrom: "Under Continue: where the video stopped",
  includedMinutes: "What's included: its length",
  includedLessons: "What's included: lessons in modules",
  includedPreviewOne: "What's included: one free preview",
  includedPreviewMany: "What's included: several free previews",
  includedCertificate: "What's included: the certificate",
  includedPlace: "What's included: progress kept",
  lessonControls: "The controls under a lesson's video, for screen readers",
  back15: "The controls: back 15 seconds",
  forward15: "The controls: forward 15 seconds",
  play: "The controls: play",
  pause: "The controls: pause",
  speed: "The controls: playback speed",
  listen: "The controls: play the video as audio",
  listening: "Said while the video plays as audio",
  chapters: "The video's chapters, under it",
};

/** The site's words in a language: its translation, English where it has none. */
export function courseWords(
  words?: Partial<Record<string, string>> | null,
): CourseWords {
  const out = { ...courseWordDefaults } as CourseWords;
  if (!words) return out;
  for (const key of courseWordKeys) {
    const text = words[key];
    if (typeof text === "string" && text.trim()) out[key] = text;
  }
  return out;
}

/** A word with its `{values}` filled in. */
export function fillWord(
  template: string,
  values: Record<string, string | number>,
) {
  return template.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in values ? String(values[name]) : whole,
  );
}

/** "1 lesson", "4 lessons", in the words given. */
export const countWord = (
  words: CourseWords,
  count: number,
  kind: "lesson" | "module",
) =>
  fillWord(
    count === 1
      ? words[kind === "lesson" ? "lessonOne" : "moduleOne"]
      : words[kind === "lesson" ? "lessonMany" : "moduleMany"],
    { count },
  );

/** "6 of 18 lessons", in the words given. */
export const progressWord = (words: CourseWords, done: number, total: number) =>
  fillWord(words.progress, { done, total: countWord(words, total, "lesson") });

/* The API ----------------------------------------------------------------- */

const wordLimit = 200;

export const courseWordsSchema = z.object({
  language: siteLanguageCodeSchema,
  words: z.record(z.string(), z.string()),
  defaults: z.record(z.string(), z.string()),
  labels: z.record(z.string(), z.string()),
  updatedAt: z.string().nullable(),
});
export const courseWordsSaveSchema = z.object({
  words: z
    .record(
      z.string(),
      z.string().max(wordLimit, "Keep each to 200 characters"),
    )
    .refine(
      (words) => Object.keys(words).every((key) => key in courseWordDefaults),
      "One of those words isn't one the course pages use",
    ),
});

export const courseTranslationSummarySchema = z.object({
  language: siteLanguageCodeSchema,
  status: z.enum(["draft", "published"]),
  hasUnpublishedChanges: z.boolean(),
  /** Fields with a translation, of the course's fields. */
  translated: z.number().int(),
  total: z.number().int(),
  outdated: z.array(z.string()),
  draftedByAgent: z.boolean(),
  path: z.string(),
  publishedAt: z.string().nullable(),
  updatedAt: z.string(),
});
export type CourseTranslationSummary = z.infer<
  typeof courseTranslationSummarySchema
>;

export const courseTranslationListSchema = z.object({
  defaultLanguage: z.string(),
  languages: z.array(siteLanguageCodeSchema),
  translations: z.array(courseTranslationSummarySchema),
});

export const courseTranslationSchema = courseTranslationSummarySchema.extend({
  courseId: z.string(),
  /** The course's words now, each with its translation's. */
  fields: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      original: z.string(),
      text: z.string(),
      max: z.number().int(),
    }),
  ),
  baseUpdatedAt: z.string(),
});
export type CourseTranslation = z.infer<typeof courseTranslationSchema>;

export const courseTranslationSaveSchema = z.object({
  fields: z.record(z.string(), z.string()),
  baseUpdatedAt: z.string().datetime({ offset: true }).optional(),
});
export type CourseTranslationSave = z.infer<typeof courseTranslationSaveSchema>;

export const courseTranslationPublishSchema = z.object({
  baseUpdatedAt: z.string().datetime({ offset: true }).optional(),
});

/** get_course_text: a course by id or address, and the language. */
export const courseTextInputSchema = z.object({
  course: z
    .string()
    .min(1)
    .max(200)
    .describe("The course's id, or its address like /courses/launch-week."),
  language: siteLanguageCodeSchema.describe(
    "The language to translate into: one of the site's other languages.",
  ),
});
export const courseTranslationToolSchema = z.object({
  course: courseTextInputSchema.shape.course,
  language: courseTextInputSchema.shape.language,
  fields: z
    .array(z.object({ key: z.string().min(1).max(200), text: z.string() }))
    .min(1)
    .max(800)
    .describe("Each field's key from get_course_text, with its translation."),
  baseUpdatedAt: z
    .string()
    .datetime({ offset: true })
    .optional()
    .describe("From get_course_text, unchanged."),
});

export const courseTranslationInstructions = [
  "Translate each field's text into the target language and send it back with the same key.",
  "Leave out fields that need no change; keys you don't send keep their translation.",
  "The About field is Markdown: keep link and image addresses exactly as they are.",
  "Don't translate brand, product or people's names.",
  "Lesson bodies are pages: translate them with get_page_text and save_page_translation.",
  "Send baseUpdatedAt back unchanged. Saving writes the translation's draft; a person publishes it.",
].join(" ");
