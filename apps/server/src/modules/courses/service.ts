/*
 * Courses (PRD 99, part A): the rows behind Admin → Courses, the course
 * pages and the player. A lesson is a page in the course's folder, made and
 * published in the page editor; the rows here keep its place in the outline
 * and what only a lesson has. Who may open a lesson is sealed on the server
 * (locks.ts); a learner's own progress is only ever answered to them.
 */
import {
  type AccessViewer,
  type AdminCourse,
  type AdminCourseList,
  type AdminCourseSummary,
  type AdminLesson,
  buildContent,
  type CourseCard,
  type CourseCreate,
  type CourseInput,
  type CourseOfferState,
  type CourseOutline,
  type CourseProgress,
  type CourseTeacher,
  coursePageSlugs,
  coursePath,
  coursePlans,
  coursesFolder,
  courseTotals,
  type EnrolmentSource,
  grantingSources,
  type Learner,
  type LessonCreate,
  type LessonProgressInput,
  type LessonUpdate,
  lessonAddress,
  lessonCreateSchema,
  lessonSlug,
  nextLesson,
  opensCourse,
  type PageContent,
  type PageLesson,
  type PublicCourse,
  type PublicModule,
  pagePath,
  readCourseAccess,
  rulesOpen,
  type SiteCourse,
  sampleCourse,
  slugify,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  eq,
  inArray,
  isNotNull,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { EventStore } from "../analytics/store.js";
import type { Pages } from "../pages/service.js";
import { draftState } from "../pages/service.js";
import { recordFirstVersions } from "../pages/versions.js";
import type { LessonLocks } from "./locks.js";

const {
  courses,
  courseModules,
  courseLessons,
  courseEnrolments,
  courseProgress,
  pages,
  authors,
  subscribers,
  auditLog,
  pageRedirects,
} = schema;

type CourseRow = typeof courses.$inferSelect;
type PageRow = typeof pages.$inferSelect;
type Published = { title?: string; description?: string } | null;

const notFound = (what = "That course doesn't exist") =>
  new HTTPException(404, { message: what });
const conflict = () =>
  new HTTPException(409, {
    message:
      "This course changed elsewhere since you opened it. Reload to see it.",
    cause: { code: "CONFLICT" },
  });

/** A new lesson's page: its title over an empty lesson, ready to write. */
export function lessonStarter(title: string, kicker = ""): PageContent {
  return buildContent([
    {
      block: "Article",
      name: "Lesson",
      props: {
        kicker,
        title,
        lead: "",
        markdown: "",
        contents: true,
        readingTime: false,
      },
    },
  ]);
}

/** A slug not yet taken: "launch", else "launch-2", "launch-3" … */
function freeSlug(base: string, taken: ReadonlySet<string>) {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const next = `${base.slice(0, 76)}-${n}`;
    if (!taken.has(next)) return next;
  }
}

const iso = (value: Date | null) => value?.toISOString() ?? null;

export function createCourses(
  db: Database,
  {
    pages: pageService,
    lessons,
    events,
    subscribe,
    onMoment,
    now = () => new Date(),
  }: {
    pages: Pick<Pages, "create" | "remove" | "update" | "move">;
    lessons: LessonLocks;
    events?: Pick<EventStore, "enqueue">;
    /**
     * The audience's double opt-in (PRD 35), for a free-with-email course:
     * "already" when the address is confirmed.
     */
    subscribe?: (input: {
      email: string;
      source: string;
      consent: string;
      elapsedMs?: number;
      nickname?: string;
    }) => Promise<{ result: "sent" | "already" }>;
    /** The app's course events (PRD 105), as each is counted. */
    onMoment?: (
      moment:
        | "course.enrolled"
        | "course.lesson_completed"
        | "course.completed",
      userId: string,
      properties: Record<string, string>,
    ) => unknown;
    now?: () => Date;
  },
) {
  /* Reading ------------------------------------------------------------ */

  async function rowById(id: string) {
    const [row] = await db.select().from(courses).where(eq(courses.id, id));
    if (!row) throw notFound();
    return row;
  }

  async function rowBySlug(slug: string) {
    const [row] = await db.select().from(courses).where(eq(courses.slug, slug));
    return row ?? null;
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
    return modules.map((module) => ({
      id: module.id,
      title: module.title,
      lessons: rows
        .filter((row) => row.lesson.moduleId === module.id)
        .map(({ lesson, page }) => adminLesson(lesson, page)),
    }));
  }

  function adminLesson(
    lesson: typeof courseLessons.$inferSelect,
    page: PageRow,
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
    };
  }

  async function enrolmentCount(courseId: string) {
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(courseEnrolments)
      .where(eq(courseEnrolments.courseId, courseId));
    return row?.count ?? 0;
  }

  function details(row: CourseRow) {
    return {
      id: row.id,
      slug: row.slug,
      title: row.title,
      summary: row.summary,
      about: row.about,
      cover: row.cover ?? null,
      teachers: row.teachers,
      outcomes: row.outcomes,
      faq: row.faq,
      followUp: row.followUp ?? null,
      seoTitle: row.seoTitle,
      seoDescription: row.seoDescription,
      status: row.status === "published" ? "published" : "draft",
      access: readCourseAccess(row.access),
    } as const;
  }

  async function adminCourse(row: CourseRow): Promise<AdminCourse> {
    const [modules, enrolments] = await Promise.all([
      adminModules(row.id),
      enrolmentCount(row.id),
    ]);
    return {
      ...details(row),
      modules,
      sample: row.id.startsWith("sample_"),
      enrolments,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      publishedAt: iso(row.publishedAt),
    };
  }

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
          bio: person.bio,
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

  /* Learners ------------------------------------------------------------- */

  async function enrolmentOf(courseId: string, userId: string) {
    const [row] = await db
      .select()
      .from(courseEnrolments)
      .where(
        and(
          eq(courseEnrolments.courseId, courseId),
          eq(courseEnrolments.userId, userId),
        ),
      );
    return row ?? null;
  }

  /** How a person's access to a course comes about, for their enrolment. */
  function sourceOf(
    course: { id: string; access: ReturnType<typeof readCourseAccess> },
    viewer: AccessViewer,
  ): EnrolmentSource {
    const asVisitor = { ...viewer, staff: false };
    if (course.access.free && viewer.signedIn) return "free";
    if (rulesOpen(course.access, asVisitor)) return "plan";
    if (viewer.courses?.includes(course.id)) return "email";
    return "staff";
  }

  function enqueue(
    name: "course.enrolled" | "course.lesson_completed" | "course.completed",
    userId: string,
    properties: Record<string, string>,
    path: string,
  ) {
    void events?.enqueue([
      {
        name,
        source: "server",
        visitorId: null,
        userId,
        sessionId: null,
        path,
        referrer: null,
        properties,
        occurredAt: now(),
      },
    ]);
    void onMoment?.(name, userId, properties);
  }

  /** Enrols someone once, when they first open a course they may take. */
  async function enrol(
    row: CourseRow,
    userId: string,
    source: EnrolmentSource,
    lessonId: string | null,
  ) {
    const at = now();
    const [created] = await db
      .insert(courseEnrolments)
      .values({
        id: crypto.randomUUID(),
        courseId: row.id,
        userId,
        source,
        lastLessonId: lessonId,
        createdAt: at,
        lastActiveAt: at,
      })
      .onConflictDoNothing()
      .returning({ id: courseEnrolments.id });
    if (created)
      enqueue(
        "course.enrolled",
        userId,
        { course: row.id, how: source },
        coursePath(row.slug),
      );
    else if (lessonId)
      await db
        .update(courseEnrolments)
        .set({ lastLessonId: lessonId, lastActiveAt: at })
        .where(
          and(
            eq(courseEnrolments.courseId, row.id),
            eq(courseEnrolments.userId, userId),
          ),
        );
  }

  /** Whether the address has a confirmation on its way, for "check your email". */
  async function pendingEmail(email: string) {
    const [row] = await db
      .select({ status: subscribers.status, consentAt: subscribers.consentAt })
      .from(subscribers)
      .where(eq(subscribers.email, email.toLowerCase()));
    return row?.status === "pending" && row.consentAt !== null;
  }

  async function progressOf(
    row: CourseRow,
    course: PublicCourse,
    viewer: AccessViewer,
    user: Learner | null,
  ): Promise<CourseProgress> {
    const access = readCourseAccess(row.access);
    const open = opensCourse({ id: row.id, access }, viewer);
    const state: CourseOfferState = open
      ? "open"
      : !user
        ? "sign-in"
        : access.email
          ? !user.emailVerified
            ? "verify"
            : (await pendingEmail(user.email))
              ? "email-sent"
              : "email"
          : coursePlans(access).length
            ? "plan"
            : "closed";
    const empty: CourseProgress = {
      signedIn: !!user,
      state,
      plans: state === "plan" || state === "sign-in" ? coursePlans(access) : [],
      enrolled: false,
      enrolledAt: null,
      completed: [],
      positions: {},
      resume: null,
      completedAt: null,
    };
    if (!user) return empty;
    const [enrolment, rows] = await Promise.all([
      enrolmentOf(row.id, user.id),
      db
        .select()
        .from(courseProgress)
        .where(
          and(
            eq(courseProgress.courseId, row.id),
            eq(courseProgress.userId, user.id),
          ),
        ),
    ]);
    const shown = new Set(
      course.modules.flatMap((module) => module.lessons.map((one) => one.id)),
    );
    const completed = rows
      .filter((one) => one.completedAt && shown.has(one.lessonId))
      .map((one) => one.lessonId);
    const positions = Object.fromEntries(
      rows
        .filter((one) => shown.has(one.lessonId) && one.positionSeconds > 0)
        .map((one) => [one.lessonId, one.positionSeconds]),
    );
    const next =
      enrolment || completed.length
        ? nextLesson(course, completed, enrolment?.lastLessonId ?? null)
        : null;
    return {
      ...empty,
      enrolled: !!enrolment,
      enrolledAt: iso(enrolment?.createdAt ?? null),
      completed,
      positions,
      resume: next
        ? {
            lessonId: next.id,
            path: next.path,
            title: next.title,
            seconds: positions[next.id] ?? 0,
          }
        : null,
      completedAt: iso(enrolment?.completedAt ?? null),
    };
  }

  /** The lesson by id, with its course, for a learner's write. */
  async function lessonForLearner(lessonId: string, viewer: AccessViewer) {
    const [found] = await db
      .select({ lesson: courseLessons, course: courses, page: pages })
      .from(courseLessons)
      .innerJoin(courses, eq(courses.id, courseLessons.courseId))
      .innerJoin(pages, eq(pages.id, courseLessons.pageId))
      .where(eq(courseLessons.id, lessonId));
    if (
      !found?.page.publishedAt ||
      (found.course.status !== "published" && !viewer.staff)
    )
      throw notFound("That lesson doesn't exist");
    const access = readCourseAccess(found.course.access);
    const open =
      opensCourse({ id: found.course.id, access }, viewer) ||
      (found.lesson.preview && found.course.status === "published");
    if (!open)
      throw new HTTPException(403, {
        message: "Enrol in the course to keep going.",
      });
    return { ...found, access };
  }

  /* Admin writes ---------------------------------------------------------- */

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

  return {
    lessons,

    /* Admin ------------------------------------------------------------- */

    async list(): Promise<AdminCourseList> {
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
            updatedAt: row.updatedAt.toISOString(),
          };
        }),
        pages: {
          course: has.has(coursePageSlugs.course),
          list: has.has(coursePageSlugs.list),
        },
        authors: people,
      };
    },

    async get(id: string) {
      return adminCourse(await rowById(id));
    },

    async create(actorId: string, input: CourseCreate) {
      const taken = await takenCourseSlugs();
      const base = input.slug ?? (slugify(input.title) || "course");
      if (input.slug && taken.has(input.slug))
        throw new HTTPException(409, {
          message: `${coursePath(input.slug)} is another course's address.`,
        });
      const slug = freeSlug(
        ["course", "list"].includes(base) ? `${base}-1` : base,
        taken,
      );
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
    },

    async update(actorId: string, id: string, input: CourseInput) {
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
          // the save is undone, unless someone has saved since.
          const { id: _id, ...was } = before;
          await db
            .update(courses)
            .set(was)
            .where(and(eq(courses.id, id), eq(courses.updatedAt, at)));
          lessons.forget();
          throw error;
        }
      return adminCourse(saved);
    },

    async remove(id: string) {
      const row = await rowById(id);
      const removed = await db.transaction(async (tx) => {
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
      });
      lessons.forget();
      return { title: row.title, lessons: removed };
    },

    async setOutline(actorId: string, id: string, outline: CourseOutline) {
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
          if (known.has(moduleId))
            await tx
              .update(courseModules)
              .set({ title: module.title, position })
              .where(eq(courseModules.id, moduleId));
          else
            await tx.insert(courseModules).values({
              id: moduleId,
              courseId: id,
              title: module.title,
              position,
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
      return adminCourse(await rowById(id));
    },

    async addLesson(actorId: string, courseId: string, raw: LessonCreate) {
      const input = lessonCreateSchema.parse(raw);
      const row = await rowById(courseId);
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
        { content: lessonStarter(input.title, module.title) },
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
          });
          await touch(tx, courseId, actorId);
        });
      } catch (error) {
        await pageService.remove(page.id).catch(() => undefined);
        throw error;
      }
      lessons.forget();
      const course = await adminCourse(await rowById(courseId));
      const lesson = course.modules
        .flatMap((one) => one.lessons)
        .find((one) => one.id === lessonId) as AdminLesson;
      return { lesson, course };
    },

    async updateLesson(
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
      if (title !== undefined)
        await pageService.update(actorId, found.pageId, { title });
      if (Object.keys(settings).length)
        await db
          .update(courseLessons)
          .set(settings)
          .where(eq(courseLessons.id, lessonId));
      await touch(db, courseId, actorId);
      lessons.forget();
      return adminCourse(await rowById(courseId));
    },

    async removeLesson(courseId: string, lessonId: string) {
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
      return adminCourse(await rowById(courseId));
    },

    /**
     * The sample course, with the template (PRD 99): only on a site with
     * no courses, so installing again changes nothing.
     */
    async installSample(actorId: string | null) {
      const added = await db.transaction((tx) =>
        installSampleCourse(tx, { actorId, at: now() }),
      );
      if (added.length) lessons.forget();
      return added;
    },

    /** The lesson a page is, for the page editor's settings; null if none. */
    async pageLesson(pageId: string): Promise<PageLesson | null> {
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
      return {
        course: {
          id: found.course.id,
          title: found.course.title,
          slug: found.course.slug,
          status: found.course.status === "published" ? "published" : "draft",
        },
        module: { id: found.module.id, title: found.module.title },
        lesson: adminLesson(found.lesson, found.page),
      };
    },

    /* The site ---------------------------------------------------------- */

    /**
     * What a course address shows: the list at /courses, or a course (a
     * draft one only for staff, as a preview kept by no one).
     */
    async site(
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
    },

    /**
     * The course a lesson page belongs to, for the player: its outline and
     * the lesson. Null for a page that isn't a lesson; 404 for a draft
     * course's lesson to anyone but staff.
     */
    async lessonContext(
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
          lesson: { id: found.lesson.id, moduleId: found.lesson.moduleId },
          ...(draft ? { preview: true } : {}),
        },
        private: draft,
      };
    },

    /**
     * A course's old addresses and where each answers 301 now, from its
     * lessons' (a new address moves them, and each keeps its old one).
     */
    async redirectMap() {
      const rows = await db
        .selectDistinct({ from: pageRedirects.fromPath, slug: courses.slug })
        .from(pageRedirects)
        .innerJoin(
          courseLessons,
          eq(courseLessons.pageId, pageRedirects.pageId),
        )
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
    },

    /** Whether staff opening this course address need its draft (the renderer). */
    async hidden(slug: string) {
      const row = await rowBySlug(slug);
      return !!row && row.status !== "published";
    },

    /**
     * Published courses, the system pages that show them, and course
     * addresses a page made before courses shows instead: for the sitemap,
     * llms files and search.
     */
    async catalogue() {
      const rows = await publishedRows();
      const system = [coursePageSlugs.course, coursePageSlugs.list];
      const addresses = [
        coursesFolder,
        ...rows.map((row) => coursePath(row.slug).slice(1)),
      ];
      const found = await db
        .select({ slug: pages.slug })
        .from(pages)
        .where(
          and(
            inArray(pages.slug, [...system, ...addresses]),
            isNotNull(pages.publishedAt),
          ),
        );
      const slugs = new Set(found.map((row) => row.slug));
      return {
        courses: await publicCourses(rows),
        live: new Set(system.filter((slug) => slugs.has(slug))),
        hidden: new Set(
          addresses.filter((slug) => slugs.has(slug)).map(pagePath),
        ),
      };
    },

    /* Learners ------------------------------------------------------------ */

    /** A learner's place in a course: theirs alone. */
    async progress(slug: string, viewer: AccessViewer, user: Learner | null) {
      const { row, course } = await shownCourse(slug, viewer.staff);
      return progressOf(row, course, viewer, user);
    },

    /**
     * A lesson opened in the player: enrols someone who may take the course
     * (once), and keeps it as where they are.
     */
    async open(lessonId: string, viewer: AccessViewer, user: Learner) {
      const found = await lessonForLearner(lessonId, viewer);
      const course = { id: found.course.id, access: found.access };
      if (opensCourse(course, viewer))
        await enrol(found.course, user.id, sourceOf(course, viewer), lessonId);
      const [shown] = await publicCourses([found.course]);
      return progressOf(found.course, shown as PublicCourse, viewer, user);
    },

    /** Where a lesson's video is, or whether it's done. */
    async saveProgress(
      lessonId: string,
      viewer: AccessViewer,
      user: Learner,
      input: LessonProgressInput,
    ) {
      const found = await lessonForLearner(lessonId, viewer);
      const at = now();
      const [before] = await db
        .select()
        .from(courseProgress)
        .where(
          and(
            eq(courseProgress.userId, user.id),
            eq(courseProgress.lessonId, lessonId),
          ),
        );
      const completedAt =
        input.complete === undefined
          ? (before?.completedAt ?? null)
          : input.complete
            ? (before?.completedAt ?? at)
            : null;
      await db
        .insert(courseProgress)
        .values({
          userId: user.id,
          lessonId,
          courseId: found.course.id,
          positionSeconds: input.seconds ?? 0,
          completedAt,
          updatedAt: at,
        })
        .onConflictDoUpdate({
          target: [courseProgress.userId, courseProgress.lessonId],
          set: {
            ...(input.seconds !== undefined
              ? { positionSeconds: input.seconds }
              : {}),
            completedAt,
            updatedAt: at,
          },
        });
      const path = pagePath(found.page.slug);
      // Counted the first time it's done, never again when it's unticked
      // and ticked: the first completion is kept, and claimed once.
      if (completedAt && !before?.firstCompletedAt) {
        const [first] = await db
          .update(courseProgress)
          .set({ firstCompletedAt: completedAt })
          .where(
            and(
              eq(courseProgress.userId, user.id),
              eq(courseProgress.lessonId, lessonId),
              sql`${courseProgress.firstCompletedAt} is null`,
            ),
          )
          .returning({ lessonId: courseProgress.lessonId });
        if (first)
          enqueue(
            "course.lesson_completed",
            user.id,
            { course: found.course.id, lesson: lessonId },
            path,
          );
      }
      const course = { id: found.course.id, access: found.access };
      if (opensCourse(course, viewer))
        await enrol(found.course, user.id, sourceOf(course, viewer), lessonId);
      const [shown] = await publicCourses([found.course]);
      const progress = await progressOf(
        found.course,
        shown as PublicCourse,
        viewer,
        user,
      );
      // The last lesson done: the course is. Its completion is counted the
      // first time only, however often a lesson is unticked and ticked.
      const total = (shown as PublicCourse).totals.lessons;
      if (
        progress.enrolled &&
        total > 0 &&
        progress.completed.length >= total
      ) {
        const [finished] = await db
          .update(courseEnrolments)
          .set({ completedAt: at })
          .where(
            and(
              eq(courseEnrolments.courseId, found.course.id),
              eq(courseEnrolments.userId, user.id),
              sql`${courseEnrolments.completedAt} is null`,
            ),
          )
          .returning({ id: courseEnrolments.id });
        if (finished) {
          const [first] = await db
            .update(courseEnrolments)
            .set({ firstCompletedAt: at })
            .where(
              and(
                eq(courseEnrolments.id, finished.id),
                sql`${courseEnrolments.firstCompletedAt} is null`,
              ),
            )
            .returning({ id: courseEnrolments.id });
          if (first)
            enqueue(
              "course.completed",
              user.id,
              { course: found.course.id },
              path,
            );
          return { ...progress, completedAt: at.toISOString() };
        }
      }
      // A lesson unticked after the end: the course isn't finished again
      // until it's done once more.
      if (progress.completedAt && progress.completed.length < total) {
        await db
          .update(courseEnrolments)
          .set({ completedAt: null })
          .where(
            and(
              eq(courseEnrolments.courseId, found.course.id),
              eq(courseEnrolments.userId, user.id),
            ),
          );
        return { ...progress, completedAt: null };
      }
      return progress;
    },

    /**
     * Free with email: the audience's double opt-in for the account's
     * address. Already confirmed, they're in.
     */
    async join(
      slug: string,
      viewer: AccessViewer,
      user: Learner,
      input: { consent: string; elapsedMs?: number; nickname?: string },
    ): Promise<{ state: CourseOfferState }> {
      const row = await rowBySlug(slug);
      if (row?.status !== "published") throw notFound();
      const access = readCourseAccess(row.access);
      if (opensCourse({ id: row.id, access }, viewer)) return { state: "open" };
      if (!access.email || !subscribe)
        throw new HTTPException(400, {
          message: "This course doesn't open with an email address.",
        });
      // Their own address first: a subscriber's isn't theirs until it is.
      if (!user.emailVerified) return { state: "verify" };
      const result = await subscribe({
        email: user.email,
        source: `course:${row.slug}`,
        ...input,
      });
      if (result.result === "sent") return { state: "email-sent" };
      await enrol(row, user.id, "email", null);
      return { state: "open" };
    },

    /**
     * The courses a person's own grants open: an enrolment that grants
     * (email, an admin's, a purchase), or a confirmed email for a course
     * that opens with one.
     */
    async grantsOf(user: Learner) {
      // An address the account hasn't verified proves nothing: anyone can
      // sign up with a subscriber's. Its email grants wait until it is.
      const sources = user.emailVerified
        ? grantingSources
        : grantingSources.filter((source) => source !== "email");
      const enrolled = sql`exists (select 1 from ${courseEnrolments} where ${courseEnrolments.courseId} = ${courses.id} and ${courseEnrolments.userId} = ${user.id} and ${inArray(courseEnrolments.source, [...sources])})`;
      const rows = await db
        .select({ id: courses.id })
        .from(courses)
        .where(
          user.emailVerified
            ? sql`${enrolled}
            or (coalesce((${courses.access} ->> 'email')::boolean, false)
              and exists (select 1 from ${subscribers} where ${subscribers.email} = ${user.email.toLowerCase()} and ${subscribers.status} = 'confirmed'))`
            : enrolled,
        );
      return rows.map((row) => row.id);
    },
  };
}
export type Courses = ReturnType<typeof createCourses>;

/* The sample course --------------------------------------------------------- */

/**
 * Installs the sample course on a site without courses: its lesson pages
 * (published, each starting its history), the course and its outline.
 * Returns the course's address, or nothing when the site has courses, an
 * admin deleted the sample before, or a page already has one of the
 * lessons' addresses. Runs in the caller's
 * transaction (the template install, the site patch).
 */
export async function installSampleCourse(
  tx: Transaction | Database,
  {
    actorId,
    at = new Date(),
    apply = true,
  }: { actorId: string | null; at?: Date; apply?: boolean },
): Promise<string[]> {
  const [any] = await tx.select({ id: courses.id }).from(courses).limit(1);
  if (any) return [];
  // An admin who deleted it meant it.
  const [deleted] = await tx
    .select({ id: auditLog.id })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.action, "course.deleted"),
        eq(auditLog.targetId, sampleCourse.id),
      ),
    )
    .limit(1);
  if (deleted) return [];
  const lessonsOf = sampleCourse.modules.flatMap((module) => module.lessons);
  const [clash] = await tx
    .select({ id: pages.id })
    .from(pages)
    .where(
      inArray(
        pages.slug,
        lessonsOf.map((lesson) => lesson.slug),
      ),
    )
    .limit(1);
  if (clash) return [];
  const added = [coursePath(sampleCourse.slug)];
  if (!apply) return added;
  const [teacher] = await tx
    .select({ id: authors.id })
    .from(authors)
    .where(eq(authors.slug, sampleCourse.teacher));
  const pageIds = new Map(
    lessonsOf.map((lesson) => [lesson.id, crypto.randomUUID()]),
  );
  const inserted = await tx
    .insert(pages)
    .values(
      lessonsOf.map((lesson) => {
        const copy = {
          title: lesson.title,
          description: lesson.description,
          content: lesson.content,
        };
        return {
          id: pageIds.get(lesson.id) as string,
          slug: lesson.slug,
          ...copy,
          published: copy,
          publishedAt: at,
          updatedBy: actorId,
          createdAt: at,
          updatedAt: at,
        };
      }),
    )
    .returning({
      id: pages.id,
      slug: pages.slug,
      published: pages.published,
    });
  await recordFirstVersions(tx as Transaction, inserted, { actorId, at });
  await tx.insert(courses).values({
    id: sampleCourse.id,
    slug: sampleCourse.slug,
    title: sampleCourse.title,
    summary: sampleCourse.summary,
    about: sampleCourse.about,
    cover: sampleCourse.cover,
    teachers: teacher ? [teacher.id] : [],
    outcomes: sampleCourse.outcomes,
    faq: sampleCourse.faq,
    followUp: sampleCourse.followUp,
    status: "published",
    access: sampleCourse.access,
    createdBy: actorId,
    updatedBy: actorId,
    createdAt: at,
    updatedAt: at,
    publishedAt: at,
  });
  await tx.insert(courseModules).values(
    sampleCourse.modules.map((module, position) => ({
      id: module.id,
      courseId: sampleCourse.id,
      title: module.title,
      position,
    })),
  );
  await tx.insert(courseLessons).values(
    sampleCourse.modules.flatMap((module) =>
      module.lessons.map((lesson, position) => ({
        id: lesson.id,
        courseId: sampleCourse.id,
        moduleId: module.id,
        pageId: pageIds.get(lesson.id) as string,
        position,
        preview: lesson.preview,
        minutes: lesson.minutes,
      })),
    ),
  );
  return added;
}

/**
 * Removes the sample course and its lesson pages, for the Remove sample
 * content action: only while it's still the sample (its `sample_` id).
 */
export async function removeSampleCourse(tx: Transaction | Database) {
  const lessonPages = await tx
    .select({ id: courseLessons.pageId })
    .from(courseLessons)
    .where(eq(courseLessons.courseId, sampleCourse.id));
  const removed = await tx
    .delete(courses)
    .where(eq(courses.id, sampleCourse.id))
    .returning({ id: courses.id });
  if (lessonPages.length)
    await tx.delete(pages).where(
      inArray(
        pages.id,
        lessonPages.map((page) => page.id),
      ),
    );
  return removed.length;
}
