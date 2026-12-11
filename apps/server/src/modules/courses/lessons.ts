/*
 * Lesson CRUD, quiz attachment validation, and page editor lesson metadata
 * (PRD 99, parts A and B1).
 */
import {
  type AdminLesson,
  type LessonCreate,
  type LessonUpdate,
  lessonAddress,
  lessonCreateSchema,
  lessonSlug,
  type PageContent,
  type PageLesson,
  pagePath,
  readFormQuiz,
  slugify,
} from "@repo/contracts";
import { and, eq, sql } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { CourseCatalog } from "./catalog.js";
import {
  type CoursesRuntime,
  courseLessons,
  courseModules,
  courses,
  forms,
  freeSlug,
  lessonStarter,
  pages,
  quizProblem,
} from "./shared.js";

export function createCourseLessons(
  runtime: CoursesRuntime,
  catalog: CourseCatalog,
) {
  const { db, pageService, lessons, rowById } = runtime;

  /**
   * Throws unless a lesson completed by its quiz names a form in quiz mode
   * (in its draft or where it's live). Whether it can be taken now (live,
   * with a question to score) is read each time it's served: until then
   * the lesson is ticked as usual, and the admin sees why.
   */
  async function checkQuiz(completeWhen: string, quizFormId: string | null) {
    if (completeWhen === "quiz" && !quizFormId)
      throw new HTTPException(400, {
        message: "Pick the quiz that completes this lesson.",
      });
    if (!quizFormId) return;
    const [form] = await db
      .select({ quiz: forms.quiz, publishedQuiz: forms.publishedQuiz })
      .from(forms)
      .where(eq(forms.id, quizFormId));
    if (!form)
      throw new HTTPException(400, {
        message: "That quiz's form doesn't exist.",
      });
    if (
      !readFormQuiz(form.quiz)?.enabled &&
      !readFormQuiz(form.publishedQuiz)?.enabled
    )
      throw new HTTPException(400, {
        message: "That form isn't a quiz. Turn on Quiz in its settings first.",
      });
  }

  /**
   * A new lesson at the end of a module, with an empty page to write, or
   * `content` made for it (an event's replay, PRD 102 part B).
   */
  async function addLesson(
    actorId: string,
    courseId: string,
    raw: LessonCreate,
    { content }: { content?: PageContent } = {},
  ) {
    const input = lessonCreateSchema.parse(raw);
    const row = await rowById(courseId);
    await checkQuiz(input.completeWhen, input.quizFormId);
    const [module] = await db
      .select()
      .from(courseModules)
      .where(
        and(
          eq(courseModules.id, input.moduleId),
          eq(courseModules.courseId, courseId),
        ),
      );
    if (!module)
      throw new HTTPException(404, { message: "That module doesn't exist" });
    const existing = await db
      .select({ slug: pages.slug })
      .from(pages)
      .where(sql`starts_with(${pages.slug}, ${`courses/${row.slug}/`})`);
    const names = new Set(
      existing.map((page) => lessonAddress(page.slug)?.lesson ?? page.slug),
    );
    if (input.name && names.has(input.name))
      throw new HTTPException(409, {
        message: `${pagePath(lessonSlug(row.slug, input.name))} is another lesson's address.`,
      });
    const name = freeSlug(
      input.name ?? (slugify(input.title) || "lesson"),
      names,
    );
    const page = await pageService.create(
      actorId,
      { title: input.title, slug: lessonSlug(row.slug, name) },
      { content: content ?? lessonStarter(input.title, module.title) },
    );
    const lessonId = crypto.randomUUID();
    try {
      await db.transaction(async (tx) => {
        // The course's row, as an outline being saved holds it: its
        // module is checked again once that's done, since it may be gone.
        await tx
          .select({ id: courses.id })
          .from(courses)
          .where(eq(courses.id, courseId))
          .for("update");
        const [still] = await tx
          .select({ id: courseModules.id })
          .from(courseModules)
          .where(
            and(
              eq(courseModules.id, module.id),
              eq(courseModules.courseId, courseId),
            ),
          );
        if (!still)
          throw new HTTPException(404, {
            message: "That module doesn't exist",
          });
        const [last] = await tx
          .select({
            position: sql<number>`coalesce(max(${courseLessons.position}), -1)::int`,
          })
          .from(courseLessons)
          .where(eq(courseLessons.moduleId, module.id));
        await tx.insert(courseLessons).values({
          id: lessonId,
          courseId,
          moduleId: module.id,
          pageId: page.id,
          position: (last?.position ?? -1) + 1,
          preview: input.preview,
          minutes: input.minutes,
          release: input.release,
          completeWhen: input.completeWhen,
          quizFormId: input.quizFormId,
        });
        await catalog.touch(tx, courseId, actorId);
      });
    } catch (error) {
      await pageService.remove(page.id).catch(() => undefined);
      throw error;
    }
    lessons.forget();
    const course = await catalog.adminCourse(await rowById(courseId));
    const lesson = course.modules
      .flatMap((one) => one.lessons)
      .find((one) => one.id === lessonId) as AdminLesson;
    return { lesson, course };
  }

  async function updateLesson(
    actorId: string,
    courseId: string,
    lessonId: string,
    input: LessonUpdate,
  ) {
    const [found] = await db
      .select()
      .from(courseLessons)
      .where(
        and(
          eq(courseLessons.id, lessonId),
          eq(courseLessons.courseId, courseId),
        ),
      );
    if (!found)
      throw new HTTPException(404, { message: "That lesson doesn't exist" });
    const { title, ...settings } = input;
    if (
      settings.completeWhen !== undefined ||
      settings.quizFormId !== undefined
    )
      await checkQuiz(
        settings.completeWhen ?? found.completeWhen,
        settings.quizFormId !== undefined
          ? settings.quizFormId
          : found.quizFormId,
      );
    if (title !== undefined)
      await pageService.update(actorId, found.pageId, { title });
    if (Object.keys(settings).length)
      await db
        .update(courseLessons)
        .set(settings)
        .where(eq(courseLessons.id, lessonId));
    await catalog.touch(db, courseId, actorId);
    lessons.forget();
    return catalog.adminCourse(await rowById(courseId));
  }

  async function removeLesson(courseId: string, lessonId: string) {
    const [found] = await db
      .select({ pageId: courseLessons.pageId })
      .from(courseLessons)
      .where(
        and(
          eq(courseLessons.id, lessonId),
          eq(courseLessons.courseId, courseId),
        ),
      );
    if (!found)
      throw new HTTPException(404, { message: "That lesson doesn't exist" });
    // The lesson goes with its page.
    await pageService.remove(found.pageId);
    lessons.forget();
    return catalog.adminCourse(await rowById(courseId));
  }

  /** The lesson a page is, for the page editor's settings; null if none. */
  async function pageLesson(pageId: string): Promise<PageLesson | null> {
    const [found] = await db
      .select({
        lesson: courseLessons,
        course: courses,
        module: courseModules,
        page: pages,
      })
      .from(courseLessons)
      .innerJoin(courses, eq(courses.id, courseLessons.courseId))
      .innerJoin(courseModules, eq(courseModules.id, courseLessons.moduleId))
      .innerJoin(pages, eq(pages.id, courseLessons.pageId))
      .where(eq(courseLessons.pageId, pageId));
    if (!found) return null;
    const [form] = found.lesson.quizFormId
      ? await db
          .select({
            status: forms.status,
            published: forms.published,
            publishedQuiz: forms.publishedQuiz,
          })
          .from(forms)
          .where(eq(forms.id, found.lesson.quizFormId))
      : [];
    return {
      course: {
        id: found.course.id,
        title: found.course.title,
        slug: found.course.slug,
        status: found.course.status === "published" ? "published" : "draft",
      },
      module: { id: found.module.id, title: found.module.title },
      lesson: catalog.adminLesson(
        found.lesson,
        found.page,
        quizProblem(found.lesson, form),
      ),
    };
  }

  return {
    addLesson,
    updateLesson,
    removeLesson,
    pageLesson,
  };
}

export type CourseLessons = ReturnType<typeof createCourseLessons>;
