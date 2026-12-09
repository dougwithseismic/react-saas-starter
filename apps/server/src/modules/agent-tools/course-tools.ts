/*
 * Courses for agents (PRD 99, part A): read a course's outline, start a
 * draft course, and add a lesson. A new course is a draft and a new lesson a
 * draft page, so nothing reaches visitors until an admin publishes it; like
 * every write tool they're off until an admin turns them on in Admin →
 * Agent tools, and each call is audited as the admin's change would be. A
 * lesson's words are a page's: write them with the page tools by its page id.
 * Part B1 adds timed release, a quiz that completes a lesson, and cohorts
 * (read here; made in Admin → Courses). Part B2 adds course_funnel, the
 * completion funnel and revenue on the course's Analytics tab, read only;
 * PRD 135 adds the course's store sales, cancellations, renewals, refunds
 * and where those who left stopped.
 * Part C2 adds the course page's translations (get_course_text, then
 * save_course_translation, which writes a draft a person publishes) and
 * check_course_import, the import's dry run, which writes nothing.
 * PRD 128 adds set_lesson_chapters: a lesson's video chapters, live at once
 * like the lesson's other settings.
 */
import {
  courseAccessSentence,
  courseCreateSchema,
  courseImportInputSchema,
  courseLimits,
  coursePath,
  courseRevenueCsvPath,
  coursesPath,
  courseTextInputSchema,
  courseTranslationInstructions,
  courseTranslationToolSchema,
  lessonChaptersSchema,
  lessonCreateSchema,
  pagePath,
  releaseRuleSchema,
  releaseWords,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { privacyFor } from "../../lib/demo-privacy.js";
import type { CourseImports } from "../courses/imports.js";
import type { Courses } from "../courses/service.js";
import type { CourseTranslations } from "../courses/translations.js";
import { type AgentTool, AgentToolFailure, defineTool } from "./registry.js";

const readOnly = { readOnlyHint: true, destructiveHint: false } as const;
// A date rule in words as an ISO time: an agent has no time zone to guess.
const iso = { isoDates: true } as const;
// Drafts only: nothing a visitor sees changes.
const drafts = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
} as const;

// A lesson's settings: live at once, and the same call twice changes
// nothing more.
const settings = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
} as const;

const chaptersInputSchema = z
  .object({
    course: z
      .string()
      .min(1)
      .max(200)
      .describe("The course's id or address (its slug)"),
    lessonId: z
      .string()
      .min(1)
      .max(200)
      .describe("The lesson's id, from get_course"),
    chapters: z
      .array(
        z
          .object({
            at: z
              .union([
                z.number().int().min(0).max(courseLimits.chapterAt),
                z.string().regex(/^\d{1,2}(:[0-5]\d){1,2}$/),
              ])
              .describe(
                'Where it starts: seconds from the start (135), or a time ("2:15", "1:02:03")',
              ),
            title: z
              .string()
              .trim()
              .min(1)
              .max(courseLimits.chapterTitle)
              .describe("What happens in it, in a few words"),
          })
          .strict(),
      )
      .max(courseLimits.chapters)
      .describe(
        "Every chapter (in any order; no two at the same second). Replaces the lesson's chapters; an empty list removes them.",
      ),
  })
  .strict();

/** "1:02:03" or 3723 as seconds. */
const secondsOf = (at: number | string) =>
  typeof at === "number"
    ? at
    : at.split(":").reduce((sum, part) => sum * 60 + Number(part), 0);

const getInputSchema = z
  .object({
    course: z
      .string()
      .min(1)
      .max(200)
      .optional()
      .describe(
        "A course's id or address (its slug). Leave out to list every course.",
      ),
  })
  .strict();

const funnelInputSchema = z
  .object({
    course: z
      .string()
      .min(1)
      .max(200)
      .describe("The course's id or address (its slug)"),
    days: z
      .union([z.literal(7), z.literal(30), z.literal(90)])
      .optional()
      .describe(
        "Only the people who enrolled in the last 7, 30 or 90 days. Leave out for all time.",
      ),
  })
  .strict();

const moduleTitle = z.string().trim().min(1).max(courseLimits.moduleTitle);

const createInputSchema = courseCreateSchema
  .extend({
    summary: z
      .string()
      .trim()
      .max(300)
      .optional()
      .describe("One or two sentences for the course page and the list"),
    modules: z
      .array(
        z.union([
          moduleTitle,
          z
            .object({
              title: moduleTitle,
              release: releaseRuleSchema.nullable().default(null),
            })
            .strict(),
        ]),
      )
      .min(1)
      .max(courseLimits.modules)
      .optional()
      .describe(
        'The modules, in order: each a title, or {title, release} to open its lessons on a timer (as in add_lesson, e.g. {"after":"enrolment","days":7} for a module a week in). Leave out for one module, Module 1. Add lessons to them with add_lesson.',
      ),
  })
  .strict();

const addInputSchema = lessonCreateSchema
  .omit({ moduleId: true })
  .extend({
    courseId: z.string().min(1).max(200).describe("The course's id"),
    moduleId: z
      .string()
      .min(1)
      .max(200)
      .optional()
      .describe("The module to add it to; leave out for the course's last"),
    release: releaseRuleSchema
      .nullable()
      .default(null)
      .describe(
        'When it opens: {"after":"enrolment","days":3} (at the start of the third calendar day after each student enrolled, in the site\'s time zone; 0 is straight away), {"after":"cohort","days":7} (days after their cohort starts; a student in no cohort counts from when they enrolled) or {"after":"date","at":"2027-01-10T09:00:00Z"}. Leave out to follow its module (open from enrolment if the module has no timer). Free previews ignore it, and a lesson a student has completed stays open.',
      ),
    completeWhen: lessonCreateSchema.shape.completeWhen.describe(
      '"marked" (the student marks it done) or "quiz" (done when they pass the quiz form in quizFormId)',
    ),
    quizFormId: lessonCreateSchema.shape.quizFormId.describe(
      "With completeWhen quiz: the id of a form with Quiz turned on (Admin → Forms), shown under the lesson once it's open. A form that isn't a quiz is refused. Until the form is live with a question whose answer is set, students tick the lesson as usual and get_course says why (`quizProblem`).",
    ),
  })
  .strict();

/** Turns the service's refusals into the tool's. */
async function asTool<T>(run: () => Promise<T>) {
  try {
    return await run();
  } catch (error) {
    if (error instanceof HTTPException)
      throw new AgentToolFailure(
        error.status === 404 ? "NOT_FOUND" : "INVALID_INPUT",
        error.message,
        error.status === 404 ? 404 : 400,
      );
    throw error;
  }
}

export function courseTools({
  courses,
  translations,
  imports,
}: {
  courses?: Courses;
  translations?: CourseTranslations;
  imports?: Pick<CourseImports, "check">;
}): AgentTool[] {
  const service = () => {
    if (!courses)
      throw new AgentToolFailure(
        "TOOL_ERROR",
        "Courses aren't available here",
        503,
      );
    return courses;
  };
  const available = <T>(part: T | undefined): T => {
    if (!part)
      throw new AgentToolFailure(
        "TOOL_ERROR",
        "Courses aren't available here",
        503,
      );
    return part;
  };
  /** A course by its id, slug or address (/courses/launch-week). */
  const courseFor = async (given: string) => {
    const slug = given
      .replace(/^https?:\/\/[^/]+/, "")
      .replace(/^\/[a-z]{2}(-[a-z0-9]+)?(?=\/courses\/)/i, "")
      .replace(new RegExp(`^${coursesPath}/`), "")
      .replace(/\/+$/, "");
    const found = (await service().list()).courses.find(
      (course) => course.id === given || course.slug === slug,
    );
    if (!found)
      throw new AgentToolFailure(
        "NOT_FOUND",
        "No course has that id or address",
        404,
      );
    return found;
  };
  const translationEditor = (courseId: string, language: string) =>
    `/admin/courses/${encodeURIComponent(courseId)}?tab=translations&language=${language}`;
  const editor = (pageId: string) =>
    `/admin/pages/${encodeURIComponent(pageId)}/edit`;
  return [
    defineTool({
      name: "get_course",
      title: "Get a course",
      description:
        "Without a course: lists every course (id, title, address, status, who it's open to, its counts of lessons, enrolments and completion). With one (id or slug): its details and outline, every module and lesson in order with each lesson's page id (write it with the page tools), address, free preview, length, whether it's published, when it opens (`release`, and `opens` in words) and how it's completed (`completeWhen`, with its quiz form), its video's chapters (`chapters`, each `at` seconds and a title), and the course's cohorts with their start dates.",
      audience: "admin",
      input: getInputSchema,
      annotations: readOnly,
      async handler(input) {
        const list = await service().list();
        if (!input.course)
          return {
            courses: list.courses.map((course) => ({
              ...course,
              path: coursePath(course.slug),
              openTo: courseAccessSentence(course.access),
              admin: `/admin/courses/${encodeURIComponent(course.id)}`,
            })),
            pages: list.pages,
          };
        const found = list.courses.find(
          (course) =>
            course.id === input.course || course.slug === input.course,
        );
        if (!found)
          throw new AgentToolFailure(
            "NOT_FOUND",
            "No course has that id or address",
            404,
          );
        const course = await service().get(found.id);
        return {
          ...course,
          path: coursePath(course.slug),
          openTo: courseAccessSentence(course.access),
          admin: `/admin/courses/${encodeURIComponent(course.id)}`,
          modules: course.modules.map((module) => ({
            ...module,
            opens: releaseWords(module.release, iso),
            lessons: module.lessons.map((lesson) => ({
              ...lesson,
              path: pagePath(lesson.slug),
              editor: editor(lesson.pageId),
              // Its own timer, else its module's; previews have none.
              opens: lesson.preview
                ? "Any time (free preview)"
                : releaseWords(lesson.release ?? module.release, iso),
            })),
          })),
        };
      },
    }),
    defineTool({
      name: "course_funnel",
      title: "Course funnel",
      description:
        "A course's completion funnel and revenue, as its Analytics tab shows them (id or slug; `days` 7, 30 or 90, or all time). The funnel follows the people who enrolled in the window, the team (admins and viewers) left out: how many enrolled, started (opened a lesson), completed each published lesson in order (the first time counts) and finished, each step with its share of those enrolled and how many fewer got that far than the step before. `dropOff` is the lesson most people stop at. Each step also has `stopped` (people whose furthest step it is) and `left` (of those, how many cancelled a subscription the course started or had a course order refunded). Revenue is only what's recorded, the team's own left out: the subscriptions the course's own offer started, on its page or a lesson's in any language and under a former address (`subscriptions`, `trials`, and their new monthly revenue `mrr` by currency, in the smallest unit), of those how many were `cancelled` and how many `renewed` at least once (`unlinked` ones started before that was recorded); the course sold alone in the store (`store`: paid `orders`, how many were `refunded`, and `amounts` by currency, the course's share of each order: `paid`, `refunded` and `net`); and how the people enrolled got in (`students`: plan, free, email, admin, purchase). A plan's revenue isn't split across what it includes. `course.csv` is where an admin or viewer, signed in, downloads the revenue CSV for the same window (a row per subscription, sale, refund and cancellation; no names or emails). Also how many certificates were issued. Reads only.",
      audience: "admin",
      input: funnelInputSchema,
      annotations: readOnly,
      async handler(input) {
        const list = await service().list();
        const found = list.courses.find(
          (course) =>
            course.id === input.course || course.slug === input.course,
        );
        if (!found)
          throw new AgentToolFailure(
            "NOT_FOUND",
            "No course has that id or address",
            404,
          );
        const funnel = await asTool(() =>
          service().funnel(found.id, { days: input.days }),
        );
        return {
          course: {
            id: found.id,
            title: found.title,
            path: coursePath(found.slug),
            status: found.status,
            analytics: `/admin/courses/${encodeURIComponent(found.id)}?tab=analytics`,
            csv: courseRevenueCsvPath(found.id, input.days),
          },
          ...funnel,
        };
      },
    }),
    defineTool({
      name: "create_course",
      title: "Create a course",
      description:
        "Starts a draft course with its modules (or one, Module 1), closed to everyone until an admin sets who it's open to and publishes it in Admin → Courses. Returns its id and its modules' ids for add_lesson.",
      audience: "admin",
      input: createInputSchema,
      annotations: drafts,
      async handler(input, { session, auditAlso }) {
        return asTool(async () => {
          const { summary, modules, ...create } = input;
          const made = await service().create(session.user.id, create);
          let course = made;
          try {
            if (summary)
              course = await service().update(session.user.id, course.id, {
                summary,
              });
            // The outline's modules: the first renames the one a course
            // starts with.
            if (modules)
              course = await service().setOutline(session.user.id, course.id, {
                modules: modules.map((module, index) => ({
                  id: index === 0 ? made.modules[0]?.id : undefined,
                  ...(typeof module === "string"
                    ? { title: module }
                    : { title: module.title, release: module.release }),
                  lessons: [],
                })),
              });
          } catch (error) {
            // The whole course or none: a call that fails leaves nothing
            // unaudited behind for a retry to duplicate.
            await service()
              .remove(made.id)
              .catch(() => undefined);
            throw error;
          }
          auditAlso({
            action: "course.created",
            targetType: "course",
            targetId: course.id,
            targetLabel: course.title,
            details: { slug: course.slug },
          });
          return {
            id: course.id,
            title: course.title,
            path: coursePath(course.slug),
            status: course.status,
            modules: course.modules.map(({ id, title, release }) => ({
              id,
              title,
              opens: releaseWords(release, iso),
            })),
            admin: `/admin/courses/${encodeURIComponent(course.id)}`,
          };
        });
      },
    }),
    defineTool({
      name: "add_lesson",
      title: "Add a lesson",
      description:
        "Adds a lesson at the end of a module: a new draft page at /courses/<course>/<lesson>, with the lesson's title over an empty article. Write it with the page tools by the page id it returns; an admin publishes it. Free previews are open to anyone. It can open on a timer (`release`) and be completed by passing a quiz form (`completeWhen` quiz with `quizFormId`).",
      audience: "admin",
      input: addInputSchema,
      annotations: drafts,
      async handler(input, { session, auditAlso }) {
        return asTool(async () => {
          const { courseId, moduleId, ...lesson } = input;
          const before = await service().get(courseId);
          const module = moduleId ?? before.modules.at(-1)?.id;
          if (!module)
            throw new AgentToolFailure(
              "INVALID_INPUT",
              "The course has no module. Add one in Admin → Courses.",
              400,
            );
          const added = await service().addLesson(session.user.id, courseId, {
            ...lesson,
            moduleId: module,
          });
          auditAlso({
            action: "course.lesson_added",
            targetType: "lesson",
            targetId: added.lesson.id,
            targetLabel: added.lesson.title,
            details: { courseId, pageId: added.lesson.pageId },
          });
          return {
            lesson: {
              ...added.lesson,
              path: pagePath(added.lesson.slug),
              editor: editor(added.lesson.pageId),
            },
            course: {
              id: added.course.id,
              title: added.course.title,
              lessons: added.course.modules.flatMap((one) => one.lessons)
                .length,
            },
          };
        });
      },
    }),
    defineTool({
      name: "set_lesson_chapters",
      title: "Set a lesson's chapters",
      description:
        "Sets the chapters of a lesson's video, as times and titles: the player lists them under the lesson's first video (a Media upload, YouTube or Vimeo) to jump to, the lock screen skips between them, and the lesson's structured data carries them as the video's parts, each linking to the lesson at its second (`?t=135`). Replaces the chapters it had; an empty list removes them. Live at once, like the lesson's other settings (no publish). Read lesson ids with get_course; a transcript's or description's timestamps are the usual source.",
      audience: "admin",
      input: chaptersInputSchema,
      annotations: settings,
      async handler(input, { session, auditAlso }) {
        return asTool(async () => {
          const course = await courseFor(input.course);
          const parsed = lessonChaptersSchema.safeParse(
            input.chapters.map((chapter) => ({
              at: secondsOf(chapter.at),
              title: chapter.title,
            })),
          );
          if (!parsed.success)
            throw new AgentToolFailure(
              "INVALID_INPUT",
              parsed.error.issues[0]?.message ?? "Check the chapters",
              400,
            );
          const after = await service().updateLesson(
            session.user.id,
            course.id,
            input.lessonId,
            { chapters: parsed.data },
          );
          const lesson = after.modules
            .flatMap((module) => module.lessons)
            .find((one) => one.id === input.lessonId);
          auditAlso({
            action: "course.lesson_updated",
            targetType: "lesson",
            targetId: input.lessonId,
            targetLabel: lesson?.title ?? input.lessonId,
            details: { courseId: course.id, chapters: parsed.data.length },
          });
          return {
            lesson: {
              id: input.lessonId,
              title: lesson?.title ?? "",
              path: lesson ? pagePath(lesson.slug) : null,
              published: lesson?.status === "published",
              chapters: lesson?.chapters ?? parsed.data,
            },
          };
        });
      },
    }),
    defineTool({
      name: "get_course_text",
      title: "Get a course's text",
      description:
        "Returns a course page's words for translating into one of the site's other languages, field by field (key, label, the original, the translation so far and its length limit): the title, summary, about, outcomes, FAQ, the closing call to action, the SEO title and description, and each module's and lesson's title. Also the translation's status, which fields changed since they were translated (`outdated`), and baseUpdatedAt to send back with save_course_translation. Lesson bodies are pages: translate them with get_page_text and save_page_translation.",
      audience: "admin",
      input: courseTextInputSchema.strict(),
      annotations: readOnly,
      async handler(input) {
        const course = await courseFor(input.course);
        const text = await available(translations).get(
          course.id,
          input.language,
        );
        return {
          ...text,
          course: {
            id: course.id,
            title: course.title,
            path: coursePath(course.slug),
          },
          instructions: courseTranslationInstructions,
          editor: translationEditor(course.id, input.language),
        };
      },
    }),
    defineTool({
      name: "save_course_translation",
      title: "Save a course translation",
      description:
        "Saves translated text into a course's translation draft in one of the site's other languages, by the keys get_course_text returned, starting the translation if there's none. Keys you don't send keep their text. Never publishes: a person reviews it in Admin → Courses → Translations and publishes it, and the course then shows at /<language>/courses/<slug>. Refused with CONFLICT when the draft changed since get_course_text; read it again and retry.",
      audience: "admin",
      input: courseTranslationToolSchema.strict(),
      annotations: drafts,
      async handler(input, { session }) {
        const course = await courseFor(input.course);
        const saved = await available(translations).save(
          course.id,
          input.language,
          {
            fields: Object.fromEntries(
              input.fields.map((field) => [field.key, field.text]),
            ),
            baseUpdatedAt: input.baseUpdatedAt,
          },
          { actorId: session.user.id, agent: true },
        );
        return {
          translation: {
            language: saved.language,
            status: saved.status,
            translated: saved.translated,
            total: saved.total,
            outdated: saved.outdated,
            updatedAt: saved.updatedAt,
          },
          editor: translationEditor(course.id, input.language),
          message: `Saved ${input.fields.length} field${input.fields.length === 1 ? "" : "s"} to the draft. Nothing is published until a person publishes it in Admin → Courses → Translations.`,
        };
      },
    }),
    defineTool({
      name: "check_course_import",
      title: "Check a course import",
      description:
        "The dry run of importing a Kajabi or Teachable export: send the file's text (CSV) and it says what importing would create, with every row it can't use and why. Writes nothing. kind course: a course export, or a list of video links one per line, becomes a draft course with its modules and lessons (title, video, text). kind students: a student export, with courseId the course to enrol them in (match picks the file's course when it lists several); it says how many accounts and enrolments are new and how much progress carries over. Importing is a person's step, in Admin → Courses → Import, where they can choose to invite the students by email.",
      audience: "admin",
      input: courseImportInputSchema,
      annotations: readOnly,
      // It looks people up by address: not for the read-only demo.
      viewers: false,
      async handler(input, { session }) {
        const check = await available(imports).check(
          input,
          privacyFor(session?.user),
        );
        return {
          ...check,
          admin: `/admin/courses/import?platform=${input.platform}&kind=${input.kind}`,
        };
      },
    }),
  ];
}
