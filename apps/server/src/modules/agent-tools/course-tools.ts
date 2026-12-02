/*
 * Courses for agents (PRD 99, part A): read a course's outline, start a
 * draft course, and add a lesson. A new course is a draft and a new lesson a
 * draft page, so nothing reaches visitors until an admin publishes it; like
 * every write tool they're off until an admin turns them on in Admin →
 * Agent tools, and each call is audited as the admin's change would be. A
 * lesson's words are a page's: write them with the page tools by its page id.
 * Part B1 adds timed release, a quiz that completes a lesson, and cohorts
 * (read here; made in Admin → Courses). Part B2 adds course_funnel, the
 * completion funnel and revenue on the course's Analytics tab, read only.
 */
import {
  courseAccessSentence,
  courseCreateSchema,
  courseLimits,
  coursePath,
  lessonCreateSchema,
  pagePath,
  releaseRuleSchema,
  releaseWords,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { Courses } from "../courses/service.js";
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

export function courseTools({ courses }: { courses?: Courses }): AgentTool[] {
  const service = () => {
    if (!courses)
      throw new AgentToolFailure(
        "TOOL_ERROR",
        "Courses aren't available here",
        503,
      );
    return courses;
  };
  const editor = (pageId: string) =>
    `/admin/pages/${encodeURIComponent(pageId)}/edit`;
  return [
    defineTool({
      name: "get_course",
      title: "Get a course",
      description:
        "Without a course: lists every course (id, title, address, status, who it's open to, its counts of lessons, enrolments and completion). With one (id or slug): its details and outline, every module and lesson in order with each lesson's page id (write it with the page tools), address, free preview, length, whether it's published, when it opens (`release`, and `opens` in words) and how it's completed (`completeWhen`, with its quiz form), and the course's cohorts with their start dates.",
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
        "A course's completion funnel and revenue, as its Analytics tab shows them (id or slug; `days` 7, 30 or 90, or all time). The funnel follows the people who enrolled in the window, the team (admins and viewers) left out: how many enrolled, started (opened a lesson), completed each published lesson in order (the first time counts) and finished, each step with its share of those enrolled and how many fewer got that far than the step before. `dropOff` is the lesson most people stop at. Revenue is only what's recorded: the subscriptions the course's own offer started (`subscriptions`, `trials`, and their new monthly revenue `mrr` by currency, in the smallest unit), and how the people enrolled got in (`students`: plan, free, email, admin, purchase). A plan's revenue isn't split across what it includes, and store orders aren't tied to a course. Also how many certificates were issued. Reads only.",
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
  ];
}
