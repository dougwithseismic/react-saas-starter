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
import { courseWordDefaults } from "./course-words.js";
import { courseLimits, type PublicCourse } from "./courses.js";
import { siteLanguageCodeSchema } from "./languages.js";

export * from "./course-words.js";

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
