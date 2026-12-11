/*
 * Public course views, published outlines, site rendering data, redirects,
 * catalogue, page editor previews, and completion funnel / revenue CSV
 * (PRD 99; PRD 135; PRD 156, parts C1 & C2).
 */
import {
  type CourseCard,
  type CourseFunnelQuery,
  type CoursePagePreview,
  type CourseTeacher,
  coursePageSlugs,
  coursePath,
  courseRevenueCsvColumns,
  coursesFolder,
  courseTotals,
  decimalAmount,
  lessonAddress,
  lessonRelease,
  type PublicCourse,
  type PublicModule,
  pagePath,
  readReleaseRule,
  type SiteCourse,
  shortTextPlain,
  toCsv,
} from "@repo/contracts";
import { and, asc, desc, eq, inArray, isNotNull, sql } from "@repo/db";
import { pageSeoFlags } from "../pages/designs.js";
import { funnelOf, revenueFileName, revenueRowsOf } from "./funnel.js";
import {
  authors,
  type CourseRow,
  type CoursesRuntime,
  courseLessons,
  courseModules,
  courses,
  details,
  liveQuizzes,
  notFound,
  type Published,
  pageRedirects,
  pages,
  quizOf,
} from "./shared.js";

export function createCoursePublic(runtime: CoursesRuntime) {
  const { db, designs, now, rowById, rowBySlug } = runtime;

  /** The published lessons of these courses, in order, with their pages. */
  async function publishedOutline(courseIds: readonly string[]) {
    if (courseIds.length === 0) return new Map<string, PublicModule[]>();
    const [modules, rows] = await Promise.all([
      db
        .select()
        .from(courseModules)
        .where(inArray(courseModules.courseId, [...courseIds]))
        .orderBy(asc(courseModules.position), asc(courseModules.id)),
      db
        .select({
          id: courseLessons.id,
          moduleId: courseLessons.moduleId,
          preview: courseLessons.preview,
          minutes: courseLessons.minutes,
          release: courseLessons.release,
          completeWhen: courseLessons.completeWhen,
          quizFormId: courseLessons.quizFormId,
          slug: pages.slug,
          title: pages.title,
          published: pages.published,
        })
        .from(courseLessons)
        .innerJoin(pages, eq(pages.id, courseLessons.pageId))
        .where(
          and(
            inArray(courseLessons.courseId, [...courseIds]),
            isNotNull(pages.publishedAt),
          ),
        )
        .orderBy(asc(courseLessons.position), asc(courseLessons.id)),
    ]);
    const live = await liveQuizzes(
      db,
      rows.map((row) => row.quizFormId),
    );
    const out = new Map<string, PublicModule[]>();
    for (const module of modules) {
      const lessonsOf = rows
        .filter((row) => row.moduleId === module.id)
        .map((row) => ({
          id: row.id,
          title: (row.published as Published)?.title || row.title,
          path: pagePath(row.slug),
          minutes: row.minutes,
          preview: row.preview,
          // Previews open to everyone, whenever.
          release: row.preview
            ? null
            : lessonRelease(
                readReleaseRule(row.release),
                readReleaseRule(module.release),
              ),
          // The form is named only to those the lesson is open to, in
          // their progress (`quizzes`).
          completeWhen: quizOf(row, live).completeWhen,
        }));
      // A module with nothing published yet isn't shown.
      if (lessonsOf.length === 0) continue;
      out.set(module.courseId, [
        ...(out.get(module.courseId) ?? []),
        { id: module.id, title: module.title, lessons: lessonsOf },
      ]);
    }
    return out;
  }

  /**
   * The published lessons of these courses set to complete by a quiz, with
   * its form, whether or not the form can be taken now.
   */
  async function quizLessonRows(courseIds: readonly string[]) {
    if (courseIds.length === 0) return [];
    return db
      .select({
        id: courseLessons.id,
        courseId: courseLessons.courseId,
        pageId: courseLessons.pageId,
        preview: courseLessons.preview,
        formId: courseLessons.quizFormId,
        title: pages.title,
        published: pages.published,
      })
      .from(courseLessons)
      .innerJoin(pages, eq(pages.id, courseLessons.pageId))
      .where(
        and(
          inArray(courseLessons.courseId, [...courseIds]),
          eq(courseLessons.completeWhen, "quiz"),
          isNotNull(courseLessons.quizFormId),
          isNotNull(pages.publishedAt),
        ),
      )
      .orderBy(asc(courseLessons.position), asc(courseLessons.id));
  }

  async function teachersOf(rows: readonly CourseRow[]) {
    const ids = [...new Set(rows.flatMap((row) => row.teachers))];
    if (ids.length === 0) return new Map<string, CourseTeacher>();
    const [people, taught] = await Promise.all([
      db.select().from(authors).where(inArray(authors.id, ids)),
      db
        .select({
          slug: courses.slug,
          title: courses.title,
          teachers: courses.teachers,
        })
        .from(courses)
        .where(eq(courses.status, "published"))
        .orderBy(asc(courses.title)),
    ]);
    return new Map(
      people.map((person) => [
        person.id,
        {
          slug: person.slug,
          name: person.name,
          role: person.role,
          // A course's teacher card shows the bio's words (PRD 97 part B).
          bio: shortTextPlain(person.bio, person.bioFormat),
          photoUrl: person.photoUrl,
          courses: taught
            .filter((course) => course.teachers.includes(person.id))
            .map(({ slug, title }) => ({ slug, title })),
        },
      ]),
    );
  }

  async function publicCourses(rows: readonly CourseRow[]) {
    const [outline, teachers] = await Promise.all([
      publishedOutline(rows.map((row) => row.id)),
      teachersOf(rows),
    ]);
    return rows.map((row): PublicCourse => {
      const modules = outline.get(row.id) ?? [];
      const base = details(row);
      return {
        id: row.id,
        slug: row.slug,
        title: row.title,
        summary: row.summary,
        about: row.about,
        cover: base.cover,
        teachers: row.teachers.flatMap((id) => {
          const person = teachers.get(id);
          // Their other courses, not this one.
          return person
            ? [
                {
                  ...person,
                  courses: person.courses.filter(
                    (course) => course.slug !== row.slug,
                  ),
                },
              ]
            : [];
        }),
        outcomes: row.outcomes,
        faq: row.faq,
        followUp: base.followUp,
        certificates: row.certificates,
        access: base.access,
        seoTitle: row.seoTitle,
        seoDescription: row.seoDescription,
        modules,
        totals: courseTotals(modules),
        updatedAt: row.updatedAt.toISOString(),
      };
    });
  }

  async function publishedRows() {
    return db
      .select()
      .from(courses)
      .where(eq(courses.status, "published"))
      .orderBy(asc(courses.title));
  }

  /** A course visitors may see: published, or any for staff. */
  async function shownCourse(slug: string, staff: boolean) {
    const row = await rowBySlug(slug);
    if (!row || (row.status !== "published" && !staff)) throw notFound();
    const [course] = await publicCourses([row]);
    return { row, course: course as PublicCourse };
  }

  /** What the funnel and the revenue CSV read: the course and its lessons. */
  async function funnelInput(courseId: string, query: CourseFunnelQuery) {
    const row = await rowById(courseId);
    const outline = await publishedOutline([row.id]);
    return {
      courseId: row.id,
      slug: row.slug,
      lessons: (outline.get(row.id) ?? []).flatMap((module) =>
        module.lessons.map(({ id, title }) => ({ id, title })),
      ),
      days: query.days ?? null,
      now: now(),
    };
  }

  /**
   * What a course address shows: the list at /courses, or a course (a
   * draft one only for staff, as a preview kept by no one).
   */
  async function site(
    at: { kind: "list" } | { kind: "course"; slug: string },
    { staff = false }: { staff?: boolean } = {},
  ): Promise<{ slug: string; course: SiteCourse; private: boolean }> {
    if (at.kind === "list") {
      const rows = await publishedRows();
      const list = await publicCourses(rows);
      return {
        slug: coursePageSlugs.list,
        course: {
          kind: "list",
          courses: list.map(
            (course): CourseCard => ({
              id: course.id,
              slug: course.slug,
              title: course.title,
              summary: course.summary,
              cover: course.cover,
              access: course.access,
              totals: course.totals,
            }),
          ),
        },
        private: false,
      };
    }
    const { row, course } = await shownCourse(at.slug, staff);
    const draft = row.status !== "published";
    return {
      slug: coursePageSlugs.course,
      course: { kind: "course", course, ...(draft ? { preview: true } : {}) },
      private: draft,
    };
  }

  /**
   * The course a lesson page belongs to, for the player: its outline and
   * the lesson. Null for a page that isn't a lesson; 404 for a draft
   * course's lesson to anyone but staff.
   */
  async function lessonContext(
    pageSlug: string,
    { staff = false }: { staff?: boolean } = {},
  ): Promise<{ course: SiteCourse; private: boolean } | null> {
    if (!lessonAddress(pageSlug)) return null;
    const [found] = await db
      .select({ lesson: courseLessons, course: courses })
      .from(courseLessons)
      .innerJoin(courses, eq(courses.id, courseLessons.courseId))
      .innerJoin(pages, eq(pages.id, courseLessons.pageId))
      .where(eq(pages.slug, pageSlug));
    if (!found) return null;
    const draft = found.course.status !== "published";
    if (draft && !staff) throw notFound("That page doesn't exist");
    const [course] = await publicCourses([found.course]);
    return {
      course: {
        kind: "lesson",
        course: course as PublicCourse,
        lesson: {
          id: found.lesson.id,
          moduleId: found.lesson.moduleId,
          // Its video's chapters (PRD 128), for the player and the
          // lesson's structured data.
          ...(found.lesson.chapters.length
            ? { chapters: found.lesson.chapters }
            : {}),
        },
        ...(draft ? { preview: true } : {}),
      },
      private: draft,
    };
  }

  /**
   * A course's old addresses and where each answers 301 now, from its
   * lessons' (a new address moves them, and each keeps its old one).
   */
  async function redirectMap() {
    const rows = await db
      .selectDistinct({ from: pageRedirects.fromPath, slug: courses.slug })
      .from(pageRedirects)
      .innerJoin(courseLessons, eq(courseLessons.pageId, pageRedirects.pageId))
      .innerJoin(courses, eq(courses.id, courseLessons.courseId))
      .where(eq(courses.status, "published"));
    const current = new Set(
      (await db.select({ slug: courses.slug }).from(courses)).map(
        (row) => row.slug,
      ),
    );
    const map = new Map<string, string>();
    for (const row of rows) {
      const old = lessonAddress(row.from.slice(1))?.course;
      if (old && !current.has(old))
        map.set(coursePath(old), coursePath(row.slug));
    }
    return map;
  }

  /**
   * What the page editor can preview the Course page with (PRD 156, part
   * C1): every course, newest change first; only published ones unless
   * `drafts`. Read only.
   */
  async function pageItems({
    drafts,
  }: {
    drafts: boolean;
  }): Promise<CoursePagePreview["items"]> {
    const rows = await db
      .select({
        id: courses.id,
        slug: courses.slug,
        title: courses.title,
        status: courses.status,
        cover: sql<string | null>`${courses.cover}->>'src'`,
      })
      .from(courses)
      .where(drafts ? undefined : eq(courses.status, "published"))
      .orderBy(desc(courses.updatedAt), asc(courses.id))
      .limit(200);
    return rows.map((row) => ({
      ...row,
      status: row.status === "published" ? "published" : "draft",
      cover: row.cover || null,
    }));
  }

  /** Whether staff opening this course address need its draft (the renderer). */
  async function hidden(slug: string) {
    const row = await rowBySlug(slug);
    return !!row && row.status !== "published";
  }

  /** Published courses as the site shows them: members home's list. */
  async function published() {
    return publicCourses(await publishedRows());
  }

  /**
   * Published courses, the courses with a live page (`paged`, by id),
   * whether the Course list page is live, and course addresses a page
   * made before courses shows instead: for the sitemap, llms files and
   * search.
   */
  async function catalogue() {
    const rows = await publishedRows();
    const addresses = [
      coursesFolder,
      ...rows.map((row) => coursePath(row.slug).slice(1)),
    ];
    const [found, paged, shown] = await Promise.all([
      db
        .select({
          slug: pages.slug,
          published: pages.published,
          passwordHash: pages.passwordHash,
        })
        .from(pages)
        .where(
          and(
            inArray(pages.slug, [coursePageSlugs.list, ...addresses]),
            isNotNull(pages.publishedAt),
          ),
        ),
      // A course has a page while its design is live (PRD 156, part
      // C2): its own, else the default, else the Course page, carrying
      // that design's SEO and access flags.
      designs.withLivePage(),
      publicCourses(rows),
    ]);
    const slugs = new Set(found.map((row) => row.slug));
    const listRow = found.find(
      (row) => row.slug === coursePageSlugs.list && row.published,
    );
    return {
      courses: shown,
      listLive: Boolean(listRow),
      listFlags: listRow ? pageSeoFlags(listRow) : null,
      paged,
      hidden: new Set(
        addresses.filter((slug) => slugs.has(slug)).map(pagePath),
      ),
    };
  }

  /**
   * The course's completion funnel and revenue (part B2), over its
   * published lessons: in the last 7, 30 or 90 days, or all time.
   */
  async function funnel(courseId: string, query: CourseFunnelQuery = {}) {
    return funnelOf(db, await funnelInput(courseId, query));
  }

  /**
   * The course's revenue as a CSV (PRD 135): a row per subscription
   * started, store sale, refund and cancellation in the window, with the
   * lesson the buyer reached; no names or email addresses.
   */
  async function revenueCsv(courseId: string, query: CourseFunnelQuery = {}) {
    const input = await funnelInput(courseId, query);
    const rows = await revenueRowsOf(db, input);
    return {
      filename: revenueFileName(input.slug, input.days),
      csv: toCsv([
        [...courseRevenueCsvColumns],
        ...rows.map((row) => [
          row.date.toISOString().slice(0, 10),
          row.kind,
          row.item,
          decimalAmount(row.amount, row.currency),
          row.currency.toUpperCase(),
          row.reached,
        ]),
      ]),
    };
  }

  return {
    publishedOutline,
    quizLessonRows,
    publicCourses,
    shownCourse,
    site,
    lessonContext,
    redirectMap,
    pageItems,
    hidden,
    published,
    catalogue,
    funnel,
    revenueCsv,
  };
}

export type CoursePublic = ReturnType<typeof createCoursePublic>;
