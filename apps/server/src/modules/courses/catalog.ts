/*
 * Admin course catalogue, outline editor, and sample installation
 * (PRD 99; PRD 156, part C2).
 */
import {
  type AdminCourse,
  type AdminCourseList,
  type AdminCourseSummary,
  type AdminLesson,
  type CourseCreate,
  type CourseInput,
  type CourseOutline,
  coursePageSlugs,
  coursePath,
  lessonAddress,
  lessonSlug,
  readReleaseRule,
  slugify,
} from "@repo/contracts";
import { and, asc, type Database, eq, inArray, isNull, sql } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { draftState } from "../pages/service.js";
import type { CourseCohorts } from "./cohorts.js";
import { installSampleCourse } from "./sample-install.js";
import {
  authors,
  type CourseRow,
  type CoursesRuntime,
  conflict,
  courseEnrolments,
  courseLessons,
  courseModules,
  courses,
  details,
  experiments,
  forms,
  freeCourseSlug,
  iso,
  missingReference,
  notFound,
  type PageRow,
  pages,
  quizProblem,
} from "./shared.js";

export function createCourseCatalog(
  runtime: CoursesRuntime,
  courseCohortsService: CourseCohorts,
) {
  const { db, pageService, lessons, designs, now, rowById } = runtime;

  function adminLesson(
    lesson: typeof courseLessons.$inferSelect,
    page: PageRow,
    problem: string | null,
  ): AdminLesson {
    const state = draftState(page as Parameters<typeof draftState>[0]);
    return {
      id: lesson.id,
      moduleId: lesson.moduleId,
      pageId: page.id,
      title: page.title,
      name: lessonAddress(page.slug)?.lesson ?? page.slug,
      slug: page.slug,
      preview: lesson.preview,
      minutes: lesson.minutes,
      status: state.status,
      hasUnpublishedChanges: state.hasUnpublishedChanges,
      release: readReleaseRule(lesson.release),
      completeWhen: lesson.completeWhen === "quiz" ? "quiz" : "marked",
      quizFormId: lesson.quizFormId,
      quizProblem: problem,
      chapters: lesson.chapters,
    };
  }

  /** The outline as the admin sees it: drafts too, by their draft titles. */
  async function adminModules(courseId: string) {
    const [modules, rows] = await Promise.all([
      db
        .select()
        .from(courseModules)
        .where(eq(courseModules.courseId, courseId))
        .orderBy(asc(courseModules.position), asc(courseModules.id)),
      db
        .select({ lesson: courseLessons, page: pages })
        .from(courseLessons)
        .innerJoin(pages, eq(pages.id, courseLessons.pageId))
        .where(eq(courseLessons.courseId, courseId))
        .orderBy(asc(courseLessons.position), asc(courseLessons.id)),
    ]);
    // The quizzes' forms, to warn about one that can't be taken.
    const formIds = [
      ...new Set(
        rows.flatMap((row) =>
          row.lesson.quizFormId ? [row.lesson.quizFormId] : [],
        ),
      ),
    ];
    const quizForms = new Map(
      formIds.length
        ? (
            await db
              .select({
                id: forms.id,
                status: forms.status,
                published: forms.published,
                publishedQuiz: forms.publishedQuiz,
              })
              .from(forms)
              .where(inArray(forms.id, formIds))
          ).map((form) => [form.id, form])
        : [],
    );
    return modules.map((module) => ({
      id: module.id,
      title: module.title,
      release: readReleaseRule(module.release),
      lessons: rows
        .filter((row) => row.lesson.moduleId === module.id)
        .map(({ lesson, page }) =>
          adminLesson(
            lesson,
            page,
            quizProblem(
              lesson,
              lesson.quizFormId ? quizForms.get(lesson.quizFormId) : undefined,
            ),
          ),
        ),
    }));
  }

  async function enrolmentCount(courseId: string) {
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(courseEnrolments)
      .where(eq(courseEnrolments.courseId, courseId));
    return row?.count ?? 0;
  }

  /**
   * Whether a split test of the page this course is drawn with is running
   * or paused (PRD 156, part C2): another design, or another default,
   * takes the course out of it, so its Page design card says so.
   */
  async function inPageTest(slug: string) {
    const [test] = await db
      .select({ id: experiments.id })
      .from(experiments)
      .innerJoin(pages, eq(pages.id, experiments.pageId))
      .where(
        and(
          eq(pages.slug, await designs.pageFor(slug)),
          eq(experiments.kind, "page"),
          inArray(experiments.status, ["running", "paused"]),
        ),
      )
      .limit(1);
    return Boolean(test);
  }

  async function adminCourse(row: CourseRow): Promise<AdminCourse> {
    const [modules, enrolments, cohorts, [cohortless], tested] =
      await Promise.all([
        adminModules(row.id),
        enrolmentCount(row.id),
        courseCohortsService.cohortsOf(row.id),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(courseEnrolments)
          .where(
            and(
              eq(courseEnrolments.courseId, row.id),
              isNull(courseEnrolments.cohortId),
            ),
          ),
        inPageTest(row.slug),
      ]);
    return {
      ...details(row),
      modules,
      cohorts,
      withoutCohort: cohortless?.count ?? 0,
      sample: row.id.startsWith("sample_"),
      enrolments,
      designId: row.designId,
      inPageTest: tested,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      publishedAt: iso(row.publishedAt),
    };
  }

  async function takenCourseSlugs(tx: Pick<Database, "select"> = db) {
    const rows = await tx.select({ slug: courses.slug }).from(courses);
    return new Set(rows.map((row) => row.slug));
  }

  function touch(tx: Pick<Database, "update">, id: string, actorId: string) {
    return tx
      .update(courses)
      .set({ updatedAt: now(), updatedBy: actorId })
      .where(eq(courses.id, id));
  }

  function checkBase(row: CourseRow, base: string | undefined) {
    if (base && new Date(base).getTime() !== row.updatedAt.getTime())
      throw conflict();
  }

  /** Throws unless every teacher is an author profile. */
  async function checkTeachers(ids: readonly string[]) {
    if (ids.length === 0) return;
    const found = await db
      .select({ id: authors.id })
      .from(authors)
      .where(inArray(authors.id, [...ids]));
    if (found.length !== new Set(ids).size)
      throw new HTTPException(400, {
        message: "Choose a teacher from Admin → Answers → Authors.",
      });
  }

  async function list(): Promise<AdminCourseList> {
    const [rows, counts, pageRows, people] = await Promise.all([
      db.select().from(courses).orderBy(asc(courses.title)),
      db
        .select({
          courseId: courseLessons.courseId,
          moduleCount: sql<number>`count(distinct ${courseLessons.moduleId})::int`,
          lessons: sql<number>`count(*)::int`,
          published: sql<number>`count(*) filter (where ${pages.publishedAt} is not null)::int`,
        })
        .from(courseLessons)
        .innerJoin(pages, eq(pages.id, courseLessons.pageId))
        .groupBy(courseLessons.courseId),
      db
        .select({ slug: pages.slug })
        .from(pages)
        .where(
          inArray(pages.slug, [coursePageSlugs.course, coursePageSlugs.list]),
        ),
      db
        .select({ id: authors.id, slug: authors.slug, name: authors.name })
        .from(authors)
        .orderBy(asc(authors.name)),
    ]);
    const [modules, enrolled] = await Promise.all([
      db
        .select({
          courseId: courseModules.courseId,
          count: sql<number>`count(*)::int`,
        })
        .from(courseModules)
        .groupBy(courseModules.courseId),
      db
        .select({
          courseId: courseEnrolments.courseId,
          count: sql<number>`count(*)::int`,
          done: sql<number>`count(${courseEnrolments.completedAt})::int`,
        })
        .from(courseEnrolments)
        .groupBy(courseEnrolments.courseId),
    ]);
    const has = new Set(pageRows.map((row) => row.slug));
    return {
      courses: rows.map((row): AdminCourseSummary => {
        const lessonCounts = counts.find((one) => one.courseId === row.id);
        const enrolment = enrolled.find((one) => one.courseId === row.id);
        const base = details(row);
        return {
          id: row.id,
          slug: row.slug,
          title: row.title,
          status: base.status,
          cover: base.cover,
          access: base.access,
          modules: modules.find((one) => one.courseId === row.id)?.count ?? 0,
          lessons: lessonCounts?.lessons ?? 0,
          published: lessonCounts?.published ?? 0,
          enrolments: enrolment?.count ?? 0,
          completion: enrolment?.count ? enrolment.done / enrolment.count : 0,
          sample: row.id.startsWith("sample_"),
          designId: row.designId,
          updatedAt: row.updatedAt.toISOString(),
        };
      }),
      pages: {
        course: has.has(coursePageSlugs.course),
        list: has.has(coursePageSlugs.list),
      },
      authors: people,
    };
  }

  async function get(id: string) {
    return adminCourse(await rowById(id));
  }

  async function create(actorId: string, input: CourseCreate) {
    const taken = await takenCourseSlugs();
    const base = input.slug ?? (slugify(input.title) || "course");
    if (input.slug && taken.has(input.slug))
      throw new HTTPException(409, {
        message: `${coursePath(input.slug)} is another course's address.`,
      });
    const slug = freeCourseSlug(base, taken);
    const id = crypto.randomUUID();
    const at = now();
    await db.transaction(async (tx) => {
      await tx.insert(courses).values({
        id,
        slug,
        title: input.title,
        createdBy: actorId,
        updatedBy: actorId,
        createdAt: at,
        updatedAt: at,
      });
      // A first module, so a lesson can be added straight away.
      await tx.insert(courseModules).values({
        id: crypto.randomUUID(),
        courseId: id,
        title: "Module 1",
        position: 0,
      });
    });
    return adminCourse(await rowById(id));
  }

  async function update(actorId: string, id: string, input: CourseInput) {
    const { baseUpdatedAt, access, status, ...rest } = input;
    const before = await rowById(id);
    checkBase(before, baseUpdatedAt);
    if (rest.teachers) await checkTeachers(rest.teachers);
    const slug = rest.slug && rest.slug !== before.slug ? rest.slug : null;
    const taken = () =>
      new HTTPException(409, {
        message: `${coursePath(slug ?? "")} is another course's address.`,
      });
    if (slug && (await takenCourseSlugs()).has(slug)) throw taken();
    // The course first: its row claims the new address, and a save made
    // since it was read wins before any lesson moves.
    const at = now();
    let saved: CourseRow | undefined;
    try {
      [saved] = await db
        .update(courses)
        .set({
          ...rest,
          ...(access ? { access } : {}),
          ...(status ? { status } : {}),
          ...(status === "published" && !before.publishedAt
            ? { publishedAt: at }
            : {}),
          updatedBy: actorId,
          updatedAt: at,
        })
        .where(
          and(
            eq(courses.id, id),
            // Saved since it was read: the other change wins.
            eq(courses.updatedAt, before.updatedAt),
          ),
        )
        .returning();
    } catch (error) {
      if ((error as { code?: string }).code === "23505") throw taken();
      throw error;
    }
    if (!saved) throw conflict();
    lessons.forget();
    if (!slug) return adminCourse(saved);
    // The lessons move with it; each published one's old address
    // redirects to its new one.
    const lessonPages = await db
      .select({ id: pages.id, slug: pages.slug })
      .from(courseLessons)
      .innerJoin(pages, eq(pages.id, courseLessons.pageId))
      .where(eq(courseLessons.courseId, id));
    if (lessonPages.length)
      try {
        await pageService.move(
          actorId,
          {
            moves: lessonPages.map((page) => ({
              id: page.id,
              slug: lessonSlug(
                slug,
                lessonAddress(page.slug)?.lesson ?? page.id,
              ),
            })),
          },
          { lessons: true },
        );
      } catch (error) {
        // The lessons stayed where they were, so the course does too:
        // the save is undone, unless someone has saved since. Its design
        // is chosen on its own (PRD 156, part C2), so it's left as it is.
        const { id: _id, designId: _design, ...was } = before;
        await db
          .update(courses)
          .set(was)
          .where(and(eq(courses.id, id), eq(courses.updatedAt, at)));
        lessons.forget();
        throw error;
      }
    return adminCourse(saved);
  }

  async function remove(id: string) {
    const row = await rowById(id);
    const removed = await db
      .transaction(async (tx) => {
        // The course's row is held first, so a lesson being added waits and
        // then fails (taking its page with it) rather than staying behind
        // as a loose page; then its lesson pages go, then the course.
        await tx
          .select({ id: courses.id })
          .from(courses)
          .where(eq(courses.id, row.id))
          .for("update");
        const gone = await tx
          .delete(pages)
          .where(
            inArray(
              pages.id,
              tx
                .select({ id: courseLessons.pageId })
                .from(courseLessons)
                .where(eq(courseLessons.courseId, row.id)),
            ),
          )
          .returning({ id: pages.id });
        await tx.delete(courses).where(eq(courses.id, row.id));
        return gone.length;
      })
      .catch((error) => {
        // A store bundle holds it (PRD 93, part D1).
        if (missingReference(error))
          throw new HTTPException(409, {
            message:
              "It's an item in a store bundle: take it out of the bundle first, or unpublish it",
          });
        throw error;
      });
    lessons.forget();
    return { title: row.title, lessons: removed };
  }

  async function setOutline(
    actorId: string,
    id: string,
    outline: CourseOutline,
  ) {
    await rowById(id);
    await db.transaction(async (tx) => {
      // The course's row is held first, and the base checked on it: a
      // lesson being added waits for the new outline (and finds its
      // module, or not), and an outline from before it is a conflict.
      const [held] = await tx
        .select()
        .from(courses)
        .where(eq(courses.id, id))
        .for("update");
      if (!held) throw notFound();
      checkBase(held, outline.baseUpdatedAt);
      const [modules, rows] = await Promise.all([
        tx
          .select({ id: courseModules.id })
          .from(courseModules)
          .where(eq(courseModules.courseId, id)),
        tx
          .select({ id: courseLessons.id })
          .from(courseLessons)
          .where(eq(courseLessons.courseId, id)),
      ]);
      const known = new Set(modules.map((module) => module.id));
      const given = outline.modules.flatMap((module) => module.lessons);
      const all = new Set(rows.map((lesson) => lesson.id));
      if (
        given.length !== all.size ||
        new Set(given).size !== given.length ||
        given.some((lesson) => !all.has(lesson))
      )
        throw new HTTPException(409, {
          message:
            "The outline changed elsewhere since you opened it. Reload to see it.",
          cause: { code: "CONFLICT" },
        });
      const keep = new Set<string>();
      for (const [position, module] of outline.modules.entries()) {
        const moduleId =
          module.id && known.has(module.id) ? module.id : crypto.randomUUID();
        keep.add(moduleId);
        // A release left out keeps what the module has (part B1).
        const release =
          module.release === undefined ? {} : { release: module.release };
        if (known.has(moduleId))
          await tx
            .update(courseModules)
            .set({ title: module.title, position, ...release })
            .where(eq(courseModules.id, moduleId));
        else
          await tx.insert(courseModules).values({
            id: moduleId,
            courseId: id,
            title: module.title,
            position,
            ...release,
          });
        for (const [index, lessonId] of module.lessons.entries())
          await tx
            .update(courseLessons)
            .set({ moduleId, position: index })
            .where(eq(courseLessons.id, lessonId));
      }
      // Every lesson has moved out of these, and a module with lessons
      // can't be deleted, so none is swept away with it.
      const gone = [...known].filter((module) => !keep.has(module));
      if (gone.length)
        await tx.delete(courseModules).where(inArray(courseModules.id, gone));
      await touch(tx, id, actorId);
    });
    lessons.forget();
    return adminCourse(await rowById(id));
  }

  /**
   * The sample course, with the template (PRD 99): only on a site with
   * no courses, so installing again changes nothing.
   */
  async function installSample(actorId: string | null) {
    const added = await db.transaction((tx) =>
      installSampleCourse(tx, { actorId, at: now() }),
    );
    if (added.length) lessons.forget();
    return added;
  }

  return {
    adminLesson,
    adminCourse,
    touch,
    list,
    get,
    create,
    update,
    remove,
    setOutline,
    installSample,
  };
}

export type CourseCatalog = ReturnType<typeof createCourseCatalog>;
