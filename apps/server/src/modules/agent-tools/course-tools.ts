/*
 * Courses for agents (PRD 99, part A): read a course's outline, start a
 * draft course, and add a lesson. A new course is a draft and a new lesson a
 * draft page, so nothing reaches visitors until an admin publishes it; like
 * every write tool they're off until an admin turns them on in Admin →
 * Agent tools, and each call is audited as the admin's change would be. A
 * lesson's words are a page's: write them with the page tools by its page id.
 */
import {
  courseAccessSentence,
  courseCreateSchema,
  courseLimits,
  coursePath,
  lessonCreateSchema,
  pagePath,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { Courses } from "../courses/service.js";
import { type AgentTool, AgentToolFailure, defineTool } from "./registry.js";

const readOnly = { readOnlyHint: true, destructiveHint: false } as const;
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

const createInputSchema = courseCreateSchema
  .extend({
    summary: z
      .string()
      .trim()
      .max(300)
      .optional()
      .describe("One or two sentences for the course page and the list"),
    modules: z
      .array(z.string().trim().min(1).max(courseLimits.moduleTitle))
      .min(1)
      .max(courseLimits.modules)
      .optional()
      .describe(
        "The modules' titles, in order. Leave out for one module, Module 1. Add lessons to them with add_lesson.",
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
        "Without a course: lists every course (id, title, address, status, who it's open to, its counts of lessons, enrolments and completion). With one (id or slug): its details and outline, every module and lesson in order with each lesson's page id (write it with the page tools), address, free preview, length and whether it's published.",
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
            lessons: module.lessons.map((lesson) => ({
              ...lesson,
              path: pagePath(lesson.slug),
              editor: editor(lesson.pageId),
            })),
          })),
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
                modules: modules.map((title, index) => ({
                  id: index === 0 ? made.modules[0]?.id : undefined,
                  title,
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
            modules: course.modules.map(({ id, title }) => ({ id, title })),
            admin: `/admin/courses/${encodeURIComponent(course.id)}`,
          };
        });
      },
    }),
    defineTool({
      name: "add_lesson",
      title: "Add a lesson",
      description:
        "Adds a lesson at the end of a module: a new draft page at /courses/<course>/<lesson>, with the lesson's title over an empty article. Write it with the page tools by the page id it returns; an admin publishes it. Free previews are open to anyone.",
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
