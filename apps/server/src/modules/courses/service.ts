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
  type CertificateIssueInput,
  type Cohort,
  type CohortInput,
  type CohortUpdate,
  type CourseCard,
  type CourseClock,
  type CourseCreate,
  type CourseFunnelQuery,
  type CourseInput,
  type CourseOfferState,
  type CourseOutline,
  type CoursePagePreview,
  type CourseProgress,
  type CourseStudents,
  type CourseStudentsQuery,
  type CourseTeacher,
  cohortInputSchema,
  coursePageSlugs,
  coursePath,
  coursePlans,
  courseRevenueCsvColumns,
  courseStudentLimit,
  coursesFolder,
  courseTotals,
  decimalAmount,
  type EnrolmentSource,
  grantingSources,
  type Learner,
  type LessonCreate,
  type LessonProgressInput,
  type LessonUpdate,
  lessonAddress,
  lessonCreateSchema,
  lessonRelease,
  lessonReleasedFor,
  lessonSlug,
  nextLesson,
  type OfflinePlan,
  type OwnCertificate,
  offlineLessonsOf,
  opensCourse,
  opensOn,
  outlineVersion,
  type PageContent,
  type PageLesson,
  type PublicCourse,
  type PublicModule,
  pagePath,
  readCourseAccess,
  readFormQuiz,
  readReleaseRule,
  reservedCourseSlugs,
  rulesOpen,
  type SiteCourse,
  type StudentEnrolInput,
  type StudentUpdateInput,
  sampleCourse,
  shortTextPlain,
  slugify,
  toCsv,
  verifiedSources,
} from "@repo/contracts";
import {
  and,
  asc,
  count,
  type Database,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  isNull,
  or,
  type SQL,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { fullView, type Privacy, sampleRow } from "../../lib/demo-privacy.js";
import { isUniqueViolation } from "../../lib/postgres-errors.js";
import type { EventStore } from "../analytics/store.js";
import type {
  BillingHookContext,
  BillingTransaction,
} from "../billing/hooks.js";
import { levelOfUser } from "../community/points.js";
import { liveQuizOf } from "../forms/service.js";
import { pageSeoFlags } from "../pages/designs.js";
import type { Pages } from "../pages/service.js";
import { draftState } from "../pages/service.js";
import { recordFirstVersions } from "../pages/versions.js";
import { plansOf } from "../paywalls/access.js";
import { ownedProducts } from "../store/owned.js";
import {
  newCertificateId,
  publicCertificate,
  savedSiteName,
} from "./certificates.js";
import { createCourseDesigns } from "./designs.js";
import { funnelOf, revenueFileName, revenueRowsOf } from "./funnel.js";
import { type LessonLocks, siteTimeZone } from "./locks.js";

const {
  courses,
  courseModules,
  courseLessons,
  courseEnrolments,
  courseProgress,
  courseCohorts,
  courseCertificates,
  formQuizAttempts,
  forms,
  user: users,
  pages,
  authors,
  subscribers,
  auditLog,
  pageRedirects,
  storeOrders,
  storeOrderItems,
  experiments,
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

/** A lesson page's Article block: its title over its words. */
export function lessonArticle(title: string, kicker = "", markdown = "") {
  return {
    block: "Article" as const,
    name: "Lesson",
    props: {
      kicker,
      title,
      lead: "",
      markdown,
      contents: true,
      readingTime: false,
    },
  };
}

/** A new lesson's page: its title over an empty lesson, ready to write. */
export function lessonStarter(title: string, kicker = ""): PageContent {
  return buildContent([lessonArticle(title, kicker)]);
}

/** A slug not yet taken: "launch", else "launch-2", "launch-3" … */
export function freeSlug(base: string, taken: ReadonlySet<string>) {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const next = `${base.slice(0, 76)}-${n}`;
    if (!taken.has(next)) return next;
  }
}

/** A new course's address: free, and never one the course pages keep. */
export function freeCourseSlug(base: string, taken: ReadonlySet<string>) {
  return freeSlug(
    reservedCourseSlugs.includes(base) ? `${base}-1` : base,
    taken,
  );
}

const iso = (value: Date | null) => value?.toISOString() ?? null;

/**
 * When someone finished every lesson published now (part B2): the latest
 * of their first completions of those lessons, or null while one is
 * missing (or nothing is published). A first completion stays when the
 * lesson's unticked, so unticking doesn't take a certificate away; a
 * lesson published later has none until it's done.
 */
export function finishedEvery(
  lessonIds: readonly string[],
  rows: readonly { lessonId: string; firstCompletedAt: Date | null }[],
): Date | null {
  if (!lessonIds.length) return null;
  const first = new Map<string, Date>();
  for (const row of rows)
    if (row.firstCompletedAt) first.set(row.lessonId, row.firstCompletedAt);
  let latest: Date | null = null;
  for (const id of lessonIds) {
    const at = first.get(id);
    if (!at) return null;
    if (!latest || at > latest) latest = at;
  }
  return latest;
}

const publishedLessonIds = (course: PublicCourse) =>
  course.modules.flatMap((module) => module.lessons.map((one) => one.id));

/**
 * How a lesson completes: by its quiz only while that's a live quiz (the
 * form live, in quiz mode, with a question to score). Otherwise it's ticked
 * as usual, so the course can always be finished.
 */
function quizOf(
  lesson: { completeWhen: string; quizFormId: string | null },
  live: ReadonlySet<string>,
) {
  return lesson.completeWhen === "quiz" &&
    lesson.quizFormId &&
    live.has(lesson.quizFormId)
    ? { completeWhen: "quiz" as const, quizFormId: lesson.quizFormId }
    : { completeWhen: "marked" as const, quizFormId: null };
}

/** Of these forms, the ones that are live quizzes now. */
async function liveQuizzes(
  db: Pick<Database, "select">,
  formIds: readonly (string | null)[],
): Promise<ReadonlySet<string>> {
  const ids = [...new Set(formIds.filter((id): id is string => !!id))];
  if (ids.length === 0) return new Set();
  const rows = await db
    .select({
      id: forms.id,
      status: forms.status,
      published: forms.published,
      publishedQuiz: forms.publishedQuiz,
    })
    .from(forms)
    .where(inArray(forms.id, ids));
  return new Set(rows.filter((row) => liveQuizOf(row)).map((row) => row.id));
}

/** Why a lesson's quiz can't be taken now, for the admin; null if it can. */
function quizProblem(
  lesson: { completeWhen: string; quizFormId: string | null },
  form:
    | Pick<typeof forms.$inferSelect, "status" | "published" | "publishedQuiz">
    | undefined,
) {
  if (lesson.completeWhen !== "quiz") return null;
  const fallback = "Until then, students tick this lesson as usual.";
  if (!lesson.quizFormId || !form)
    return `Its quiz's form was deleted: pick another. ${fallback}`;
  if (form.status !== "live" || !form.published)
    return `Its quiz's form is ${form.status === "closed" ? "closed" : "a draft"}: students can take it once it's live. ${fallback}`;
  if (!readFormQuiz(form.publishedQuiz)?.enabled)
    return `Its form isn't a quiz where it's live: turn on Quiz in its settings and publish it. ${fallback}`;
  if (!liveQuizOf(form))
    return `Its quiz has no question with a right answer set: mark at least one in the form's Quiz settings and publish it. ${fallback}`;
  return null;
}

/**
 * The courses a person's own grants open: an enrolment that grants
 * (email, an admin's), a store order of theirs that includes the course (a
 * bundle's, PRD 93 part D1, or the course sold alone, PRD 99 part C1)
 * while it's paid and not taken back, or a confirmed email for a course
 * that opens with one. Shared with the course emails.
 */
export async function courseGrants(
  db: Pick<Database, "select">,
  user: Learner,
) {
  // An address the account hasn't verified proves nothing: anyone can
  // sign up with a subscriber's. Its email grants wait until it is.
  const sources = user.emailVerified
    ? grantingSources
    : grantingSources.filter((source) => !verifiedSources.includes(source));
  const enrolled = sql`(exists (select 1 from ${courseEnrolments} where ${courseEnrolments.courseId} = ${courses.id} and ${courseEnrolments.userId} = ${user.id} and ${inArray(courseEnrolments.source, [...sources])})
    or exists (select 1 from ${storeOrderItems} join ${storeOrders} on ${storeOrders.id} = ${storeOrderItems.orderId} where ${storeOrderItems.courseId} = ${courses.id} and ${storeOrderItems.revokedAt} is null and ${storeOrders.userId} = ${user.id} and ${storeOrders.status} in ('paid', 'partially_refunded') and ${storeOrders.cancelledAt} is null and ${storeOrders.suspendedAt} is null))`;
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
}

/** The lessons a person has completed, by course. */
async function doneLessons(
  db: Pick<Database, "select">,
  userId: string,
  courseId?: string,
) {
  const rows = await db
    .select({
      courseId: courseProgress.courseId,
      lessonId: courseProgress.lessonId,
    })
    .from(courseProgress)
    .where(
      and(
        eq(courseProgress.userId, userId),
        isNotNull(courseProgress.completedAt),
        courseId ? eq(courseProgress.courseId, courseId) : undefined,
      ),
    );
  const out = new Map<string, string[]>();
  for (const row of rows)
    out.set(row.courseId, [...(out.get(row.courseId) ?? []), row.lessonId]);
  return out;
}

/**
 * When a person's clock started in each course they're enrolled in, with
 * the lessons they've completed there (which never lock again).
 */
export async function courseClocks(
  db: Pick<Database, "select">,
  userId: string,
): Promise<Record<string, CourseClock>> {
  const [rows, done] = await Promise.all([
    db
      .select({
        courseId: courseEnrolments.courseId,
        enrolledAt: courseEnrolments.createdAt,
        cohortStartsAt: courseCohorts.startsAt,
      })
      .from(courseEnrolments)
      .leftJoin(courseCohorts, eq(courseCohorts.id, courseEnrolments.cohortId))
      .where(eq(courseEnrolments.userId, userId)),
    doneLessons(db, userId),
  ]);
  return Object.fromEntries(
    rows.map((row) => [
      row.courseId,
      {
        enrolledAt: row.enrolledAt.toISOString(),
        cohortStartsAt: iso(row.cohortStartsAt),
        done: done.get(row.courseId) ?? [],
      },
    ]),
  );
}

/**
 * What a person may open, without a request: their plans, grants and
 * clocks, or everything for an admin. For the quiz listener and the course
 * emails.
 */
export async function viewerOf(
  db: Database,
  userId: string,
): Promise<{
  viewer: AccessViewer;
  learner: Learner;
  /** Their account's role, for callers that also tell read-only ones. */
  role: string | null;
} | null> {
  const [person] = await db
    .select({
      id: users.id,
      email: users.email,
      emailVerified: users.emailVerified,
      role: users.role,
    })
    .from(users)
    .where(eq(users.id, userId));
  if (!person) return null;
  const learner = {
    id: person.id,
    email: person.email,
    emailVerified: person.emailVerified,
  };
  const role = person.role ?? null;
  if (person.role === "admin")
    return {
      learner,
      role,
      viewer: { signedIn: true, plans: [], staff: true },
    };
  const [plans, granted, clocks, owned, level] = await Promise.all([
    plansOf(db, userId),
    courseGrants(db, learner),
    courseClocks(db, userId),
    // What they bought (PRD 94, part C), for "Bought a product" rules.
    ownedProducts(db, learner),
    // Their community level (PRD 102, part C), for "Unlocks at level N".
    levelOfUser(db, userId),
  ]);
  return {
    learner,
    role,
    viewer: {
      signedIn: true,
      plans,
      staff: false,
      ...(granted.length ? { courses: granted } : {}),
      ...(owned.length ? { products: owned } : {}),
      ...(level > 1 ? { level } : {}),
      courseClocks: clocks,
    },
  };
}

/**
 * Enrols a store order's buyer in the courses it granted, a bundle's (PRD
 * 93, part D1) or one sold alone (PRD 99, part C1, source `purchase`),
 * inside the paid webhook's transaction. The enrolment is their place in
 * the course (progress, cohort, emails); the order's line is what opens
 * it. One already there stays as it is, with its own source.
 */
export function courseOrderGrants({
  events,
  onMoment,
  now = () => new Date(),
}: {
  events?: Pick<EventStore, "enqueue">;
  onMoment?: (
    moment: "course.enrolled",
    userId: string,
    properties: Record<string, string>,
  ) => unknown;
  now?: () => Date;
}) {
  return async (
    tx: BillingTransaction,
    input: {
      userId: string;
      courses: { courseId: string; source: "bundle" | "purchase" }[];
    },
    context: BillingHookContext,
  ) => {
    if (!input.courses.length) return;
    const at = now();
    const created = await tx
      .insert(courseEnrolments)
      .values(
        input.courses.map(({ courseId, source }) => ({
          id: crypto.randomUUID(),
          courseId,
          userId: input.userId,
          source,
          createdAt: at,
          lastActiveAt: at,
          cohortId: sql`(select ${courseCohorts.id} from ${courseCohorts} where ${courseCohorts.courseId} = ${courseId} and ${courseCohorts.enrolling} limit 1)`,
        })),
      )
      .onConflictDoNothing()
      .returning({
        courseId: courseEnrolments.courseId,
        source: courseEnrolments.source,
      });
    if (!created.length) return;
    const how = new Map(created.map((row) => [row.courseId, row.source]));
    const slugs = await tx
      .select({ id: courses.id, slug: courses.slug })
      .from(courses)
      .where(
        inArray(
          courses.id,
          created.map((row) => row.courseId),
        ),
      );
    context.afterCommit(() => {
      for (const { id, slug } of slugs) {
        const properties = { course: id, how: how.get(id) ?? "bundle" };
        void events?.enqueue([
          {
            name: "course.enrolled",
            source: "server",
            visitorId: null,
            userId: input.userId,
            sessionId: null,
            path: coursePath(slug),
            referrer: null,
            properties,
            occurredAt: at,
          },
        ]);
        void onMoment?.("course.enrolled", input.userId, properties);
      }
    });
  };
}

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
      certificates: row.certificates,
      seoTitle: row.seoTitle,
      seoDescription: row.seoDescription,
      status: row.status === "published" ? "published" : "draft",
      access: readCourseAccess(row.access),
      comments: row.comments,
    } as const;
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
        cohortsOf(row.id),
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

  /** A course's cohorts by start date, with how many are in each. */
  async function cohortsOf(courseId: string): Promise<Cohort[]> {
    const rows = await db
      .select({
        cohort: courseCohorts,
        students: sql<number>`(select count(*)::int from ${courseEnrolments} where ${courseEnrolments.cohortId} = ${courseCohorts.id})`,
      })
      .from(courseCohorts)
      .where(eq(courseCohorts.courseId, courseId))
      .orderBy(asc(courseCohorts.startsAt), asc(courseCohorts.id));
    return rows.map(({ cohort, students }) => ({
      id: cohort.id,
      name: cohort.name,
      startsAt: cohort.startsAt.toISOString(),
      enrolling: cohort.enrolling,
      students,
    }));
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
    // Granted with no enrolment yet: a confirmed email, or a bundle's
    // order (whose enrolment grants nothing once the order is refunded).
    if (viewer.courses?.includes(course.id))
      return course.access.email ? "email" : "bundle";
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
        // New enrolments join the course's enrolling cohort (part B1).
        cohortId: enrollingCohort(row.id),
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

  /** The course's enrolling cohort, as a value for an insert. */
  function enrollingCohort(courseId: string) {
    return sql`(select ${courseCohorts.id} from ${courseCohorts} where ${courseCohorts.courseId} = ${courseId} and ${courseCohorts.enrolling} limit 1)`;
  }

  /**
   * A person's clock in a course: their enrolment, its cohort and the
   * lessons they've completed, or, before they've enrolled, now and the
   * cohort they'd join.
   */
  async function clockOf(
    courseId: string,
    userId: string | null,
  ): Promise<CourseClock> {
    if (userId) {
      const [[mine], done] = await Promise.all([
        db
          .select({
            enrolledAt: courseEnrolments.createdAt,
            cohortStartsAt: courseCohorts.startsAt,
          })
          .from(courseEnrolments)
          .leftJoin(
            courseCohorts,
            eq(courseCohorts.id, courseEnrolments.cohortId),
          )
          .where(
            and(
              eq(courseEnrolments.courseId, courseId),
              eq(courseEnrolments.userId, userId),
            ),
          ),
        doneLessons(db, userId, courseId),
      ]);
      if (mine)
        return {
          enrolledAt: mine.enrolledAt.toISOString(),
          cohortStartsAt: iso(mine.cohortStartsAt),
          done: done.get(courseId) ?? [],
        };
    }
    const [joins] = await db
      .select({ startsAt: courseCohorts.startsAt })
      .from(courseCohorts)
      .where(
        and(
          eq(courseCohorts.courseId, courseId),
          eq(courseCohorts.enrolling, true),
        ),
      );
    return { enrolledAt: null, cohortStartsAt: iso(joins?.startsAt ?? null) };
  }

  /**
   * Why a lesson is shut to someone with the course. No date in words: the
   * server doesn't know the reader's time zone, and the syllabus shows it
   * in theirs.
   */
  const notOpenYet =
    "This lesson isn't open to you yet. The syllabus shows when it opens.";

  /** Whether someone has passed a quiz. */
  async function passedQuiz(formId: string, userId: string) {
    const [passed] = await db
      .select({ id: formQuizAttempts.id })
      .from(formQuizAttempts)
      .where(
        and(
          eq(formQuizAttempts.formId, formId),
          eq(formQuizAttempts.userId, userId),
          eq(formQuizAttempts.passed, true),
        ),
      )
      .limit(1);
    return !!passed;
  }

  /** Throws unless the cohort is this course's; null is none. */
  async function checkCohort(courseId: string, cohortId: string | null) {
    if (cohortId === null) return null;
    const [found] = await db
      .select({ id: courseCohorts.id })
      .from(courseCohorts)
      .where(
        and(
          eq(courseCohorts.id, cohortId),
          eq(courseCohorts.courseId, courseId),
        ),
      );
    if (!found)
      throw new HTTPException(404, {
        message: "That cohort isn't this course's",
      });
    return found.id;
  }

  async function cohortRow(courseId: string, cohortId: string) {
    const [found] = (await cohortsOf(courseId)).filter(
      (cohort) => cohort.id === cohortId,
    );
    if (!found)
      throw new HTTPException(404, { message: "That cohort doesn't exist" });
    return found;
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
    let state: CourseOfferState = open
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
    // Imported from another platform (part C2), on an address the account
    // hasn't verified: the course opens once it is.
    if (
      !open &&
      user &&
      !user.emailVerified &&
      state !== "verify" &&
      (await enrolmentOf(row.id, user.id))?.source === "import"
    )
      state = "verify";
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
      opensAt: {},
      cohort: null,
      quizzes: {},
      everyLessonDone: false,
    };
    if (!user) return empty;
    const [enrolment, rows, quizRows] = await Promise.all([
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
      quizLessonRows([row.id]),
    ]);
    const [[cohort], certificate] = await Promise.all([
      enrolment?.cohortId
        ? db
            .select()
            .from(courseCohorts)
            .where(eq(courseCohorts.id, enrolment.cohortId))
        : [],
      enrolment ? certificateOf(enrolment.id) : null,
    ]);
    const lessonIds = publishedLessonIds(course);
    const shown = new Set(lessonIds);
    const completed = rows
      .filter((one) => one.completedAt && shown.has(one.lessonId))
      .map((one) => one.lessonId);
    // Timed lessons not open to them yet (part B1): staff see them all,
    // someone without the course sees its offer instead, and a lesson
    // they've completed stays open.
    const opensAt: Record<string, string | null> = {};
    const timed = course.modules
      .flatMap((module) => module.lessons)
      .filter((lesson) => lesson.release);
    if (open && !viewer.staff && timed.length) {
      const clock: CourseClock = enrolment
        ? {
            enrolledAt: enrolment.createdAt.toISOString(),
            cohortStartsAt: iso(cohort?.startsAt ?? null),
            done: completed,
          }
        : await clockOf(row.id, null);
      const [at, zone] = [now().getTime(), await siteTimeZone(db)];
      for (const lesson of timed)
        if (!lessonReleasedFor(lesson.id, lesson.release, clock, at, zone))
          opensAt[lesson.id] = opensOn(lesson.release, clock, at, zone);
    }
    // The quiz of each lesson open to them (part B1): a lesson they can't
    // open names no form, so its questions can't be read or taken early.
    const previews = new Set(
      course.modules
        .flatMap((module) => module.lessons)
        .filter((lesson) => lesson.preview)
        .map((lesson) => lesson.id),
    );
    const live = await liveQuizzes(
      db,
      quizRows.map((one) => one.formId),
    );
    const quizzes: Record<string, string> = {};
    for (const one of quizRows)
      if (
        one.formId &&
        live.has(one.formId) &&
        shown.has(one.id) &&
        (viewer.staff || previews.has(one.id) || (open && !(one.id in opensAt)))
      )
        quizzes[one.id] = one.formId;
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
      opensAt,
      cohort: cohort
        ? {
            id: cohort.id,
            name: cohort.name,
            startsAt: cohort.startsAt.toISOString(),
          }
        : null,
      quizzes,
      certificate,
      everyLessonDone: !!finishedEvery(lessonIds, rows),
    };
  }

  /** The certificate issued for an enrolment (part B2), or null. */
  async function certificateOf(
    enrolmentId: string,
  ): Promise<OwnCertificate | null> {
    const [row] = await db
      .select({
        id: courseCertificates.id,
        name: courseCertificates.name,
        issuedAt: courseCertificates.issuedAt,
      })
      .from(courseCertificates)
      .where(eq(courseCertificates.enrolmentId, enrolmentId));
    return row ? { ...row, issuedAt: row.issuedAt.toISOString() } : null;
  }

  /**
   * The lesson by id, with its course, for a learner's write, and whether
   * its timing has opened it for them yet (part B1).
   */
  async function lessonForLearner(
    lessonId: string,
    viewer: AccessViewer,
    userId: string | null,
  ) {
    const [found] = await db
      .select({
        lesson: courseLessons,
        course: courses,
        page: pages,
        moduleRelease: courseModules.release,
      })
      .from(courseLessons)
      .innerJoin(courses, eq(courses.id, courseLessons.courseId))
      .innerJoin(pages, eq(pages.id, courseLessons.pageId))
      .innerJoin(
        courseModules,
        and(
          eq(courseModules.id, courseLessons.moduleId),
          eq(courseModules.courseId, courseLessons.courseId),
        ),
      )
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
    // How it completes: by its quiz only while that's a live quiz.
    const quiz = quizOf(
      found.lesson,
      await liveQuizzes(db, [found.lesson.quizFormId]),
    );
    // Free previews and staff never wait.
    const preview = found.lesson.preview && found.course.status === "published";
    const release =
      preview || viewer.staff
        ? null
        : lessonRelease(
            readReleaseRule(found.lesson.release),
            readReleaseRule(found.moduleRelease),
          );
    const released = await timingOpens(
      found.lesson.id,
      found.course.id,
      release,
      userId,
    );
    return { ...found, access, quiz, released };
  }

  /** Whether a lesson's timing (null: none) has opened it for this person. */
  async function timingOpens(
    lessonId: string,
    courseId: string,
    release: ReturnType<typeof lessonRelease>,
    userId: string | null,
  ) {
    if (!release) return true;
    const [clock, zone] = await Promise.all([
      clockOf(courseId, userId),
      siteTimeZone(db),
    ]);
    return lessonReleasedFor(lessonId, release, clock, now().getTime(), zone);
  }
  type LearnerLesson = Awaited<ReturnType<typeof lessonForLearner>>;

  /**
   * Saves where a lesson's video is, or whether it's done, and finishes
   * the course when it's the last: a learner's tick, or a quiz passed.
   */
  async function writeProgress(
    found: LearnerLesson,
    viewer: AccessViewer,
    user: Learner,
    input: LessonProgressInput,
  ): Promise<CourseProgress> {
    const lessonId = found.lesson.id;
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
    if (progress.enrolled && total > 0 && progress.completed.length >= total) {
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
  }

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

  // A design per course (PRD 156, part C2).
  const designs = createCourseDesigns(db);

  return {
    lessons,
    designs,

    /**
     * Whether a lesson's timing has opened it for this person (part B1):
     * free previews never wait. Comments (PRD 101, part B) read it so a
     * lesson that hasn't opened keeps its thread sealed too.
     */
    async lessonReleased(lessonId: string, userId: string | null) {
      const [found] = await db
        .select({
          courseId: courseLessons.courseId,
          preview: courseLessons.preview,
          release: courseLessons.release,
          moduleRelease: courseModules.release,
        })
        .from(courseLessons)
        .innerJoin(
          courseModules,
          and(
            eq(courseModules.id, courseLessons.moduleId),
            eq(courseModules.courseId, courseLessons.courseId),
          ),
        )
        .where(eq(courseLessons.id, lessonId));
      if (!found || found.preview) return true;
      return timingOpens(
        lessonId,
        found.courseId,
        lessonRelease(
          readReleaseRule(found.release),
          readReleaseRule(found.moduleRelease),
        ),
        userId,
      );
    },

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
    },

    async remove(id: string) {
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
    },

    /**
     * A new lesson at the end of a module, with an empty page to write, or
     * `content` made for it (an event's replay, PRD 102 part B).
     */
    async addLesson(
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
        lesson: adminLesson(
          found.lesson,
          found.page,
          quizProblem(found.lesson, form),
        ),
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

    /**
     * What the page editor can preview the Course page with (PRD 156, part
     * C1): every course, newest change first; only published ones unless
     * `drafts`. Read only.
     */
    async pageItems({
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
    },

    /** Whether staff opening this course address need its draft (the renderer). */
    async hidden(slug: string) {
      const row = await rowBySlug(slug);
      return !!row && row.status !== "published";
    },

    /** Published courses as the site shows them: members home's list. */
    async published() {
      return publicCourses(await publishedRows());
    },

    /**
     * Published courses, the courses with a live page (`paged`, by id),
     * whether the Course list page is live, and course addresses a page
     * made before courses shows instead: for the sitemap, llms files and
     * search.
     */
    async catalogue() {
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
    },

    /* Learners ------------------------------------------------------------ */

    /** A learner's place in a course: theirs alone. */
    async progress(slug: string, viewer: AccessViewer, user: Learner | null) {
      const { row, course } = await shownCourse(slug, viewer.staff);
      return progressOf(row, course, viewer, user);
    },

    /**
     * What a member may save of a published course, or one module of it,
     * for offline (PRD 137): the published lessons whose timer has opened
     * for them, each with when its page was last published and its quiz;
     * timed lessons apart, never saved. Refused (403) unless the course is
     * open to them, and 404 for a course that isn't published or a module
     * it doesn't have. Each lesson is then fetched through the pages API,
     * which seals what they can't open as it always does.
     */
    async offlinePlan(
      slug: string,
      viewer: AccessViewer,
      user: Learner,
      moduleId?: string,
    ): Promise<OfflinePlan> {
      const { row, course } = await shownCourse(slug, false);
      const progress = await progressOf(row, course, viewer, user);
      if (progress.state !== "open")
        throw new HTTPException(403, {
          message: "The course isn't open to this account",
        });
      const picked = offlineLessonsOf(course, progress, moduleId);
      if (!picked)
        throw new HTTPException(404, {
          message: "The course has no module with that id",
        });
      const ids = picked.lessons.map((lesson) => lesson.id);
      const published = ids.length
        ? await db
            .select({ id: courseLessons.id, at: pages.publishedAt })
            .from(courseLessons)
            .innerJoin(pages, eq(pages.id, courseLessons.pageId))
            .where(inArray(courseLessons.id, ids))
        : [];
      const versionOf = new Map(
        published.map((one) => [one.id, iso(one.at) ?? ""]),
      );
      return {
        course: {
          id: row.id,
          slug: row.slug,
          title: course.title,
          path: coursePath(row.slug),
        },
        module: picked.module,
        outline: outlineVersion(course),
        lessons: picked.lessons.map((lesson) => ({
          ...lesson,
          version: versionOf.get(lesson.id) ?? "",
        })),
        timed: picked.timed,
      };
    },

    /**
     * The learner's certificate of a course they've finished (part B2):
     * issued the first time, once per enrolment, with the course's title,
     * teachers and length as they are now and the date they finished it
     * (their last first completion of a lesson published now). The name is
     * their account's, or one they give; asking again with a name changes
     * it on the same certificate. Refused while the course gives no
     * certificates or they haven't completed every lesson published now
     * (each counted the first time, so unticking one doesn't matter).
     */
    async certificate(
      slug: string,
      viewer: AccessViewer,
      user: Learner,
      input: CertificateIssueInput,
    ): Promise<OwnCertificate> {
      const { row, course } = await shownCourse(slug, viewer.staff);
      if (!row.certificates)
        throw new HTTPException(403, {
          message: "This course doesn't give certificates",
        });
      const unfinished = () =>
        new HTTPException(409, {
          message: "Finish every lesson to get the certificate",
        });
      const enrolment = await enrolmentOf(row.id, user.id);
      if (!enrolment) throw unfinished();
      const existing = await certificateOf(enrolment.id);
      if (existing) {
        if (!input.name || input.name === existing.name) return existing;
        await db
          .update(courseCertificates)
          .set({ name: input.name })
          .where(eq(courseCertificates.id, existing.id));
        return { ...existing, name: input.name };
      }
      // Every lesson published now, each completed at least once: the
      // course finishing once isn't enough when lessons were added since.
      const firsts = await db
        .select({
          lessonId: courseProgress.lessonId,
          firstCompletedAt: courseProgress.firstCompletedAt,
        })
        .from(courseProgress)
        .where(
          and(
            eq(courseProgress.courseId, row.id),
            eq(courseProgress.userId, user.id),
          ),
        );
      const completedAt = finishedEvery(publishedLessonIds(course), firsts);
      if (!completedAt) throw unfinished();
      const [account] = await db
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, user.id));
      const name = input.name ?? account?.name?.trim();
      if (!name)
        throw new HTTPException(400, {
          message: "Enter the name to put on it",
        });
      const issue = db.insert(courseCertificates).values({
        id: newCertificateId(),
        enrolmentId: enrolment.id,
        courseId: row.id,
        name: name.slice(0, 120),
        courseTitle: course.title,
        teachers: course.teachers.map((teacher) => teacher.name),
        lessons: course.totals.lessons,
        minutes: course.totals.minutes,
        completedAt,
        issuedAt: now(),
      });
      // Asked twice at once: the first one issues it, and a name given in
      // the second renames it, as asking again with a name always does
      // (without one, the name already on it stays).
      await (input.name
        ? issue.onConflictDoUpdate({
            target: courseCertificates.enrolmentId,
            set: { name: input.name },
          })
        : issue.onConflictDoNothing({
            target: courseCertificates.enrolmentId,
          }));
      return (await certificateOf(enrolment.id)) as OwnCertificate;
    },

    /**
     * A certificate as anyone with its link sees it (part B2), issued by
     * the site at `origin` under its name (the saved one when `name` isn't
     * given), or null.
     */
    publicCertificate(
      id: string,
      site: { origin: string; name?: () => Promise<string> },
    ) {
      return publicCertificate(db, id, async () => ({
        name: await (site.name ?? (() => savedSiteName(db)))(),
        url: site.origin.replace(/\/+$/, ""),
      }));
    },

    /**
     * The course's completion funnel and revenue (part B2), over its
     * published lessons: in the last 7, 30 or 90 days, or all time.
     */
    async funnel(courseId: string, query: CourseFunnelQuery = {}) {
      return funnelOf(db, await funnelInput(courseId, query));
    },

    /**
     * The course's revenue as a CSV (PRD 135): a row per subscription
     * started, store sale, refund and cancellation in the window, with the
     * lesson the buyer reached; no names or email addresses.
     */
    async revenueCsv(courseId: string, query: CourseFunnelQuery = {}) {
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
    },

    /**
     * A lesson opened in the player: enrols someone who may take the course
     * (once), and keeps it as where they are.
     */
    async open(lessonId: string, viewer: AccessViewer, user: Learner) {
      const found = await lessonForLearner(lessonId, viewer, user.id);
      const course = { id: found.course.id, access: found.access };
      const takes = opensCourse(course, viewer);
      // Opening a lesson that isn't open yet still enrols them (their
      // clock starts), but Continue doesn't point at it.
      if (takes)
        await enrol(
          found.course,
          user.id,
          sourceOf(course, viewer),
          found.released ? lessonId : null,
        );
      // A quiz passed elsewhere first (the form is another open lesson's
      // too) completes this one when it's opened. Its own quiz can't be
      // taken before it opens.
      const quiz = found.quiz;
      if (takes && found.released && quiz.quizFormId) {
        const [done] = await db
          .select({ at: courseProgress.completedAt })
          .from(courseProgress)
          .where(
            and(
              eq(courseProgress.userId, user.id),
              eq(courseProgress.lessonId, lessonId),
            ),
          );
        if (!done?.at && (await passedQuiz(quiz.quizFormId, user.id)))
          return writeProgress(found, viewer, user, { complete: true });
      }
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
      const found = await lessonForLearner(lessonId, viewer, user.id);
      // A lesson not open yet takes nothing (part B1).
      if (!found.released)
        throw new HTTPException(403, { message: notOpenYet });
      // Passing its quiz is the only way a quiz lesson is done.
      if (input.complete !== undefined && found.quiz.completeWhen === "quiz")
        throw new HTTPException(409, {
          message: "This lesson completes when you pass its quiz.",
        });
      return writeProgress(found, viewer, user, input);
    },

    /**
     * A quiz passed (the forms service's listener): the open lessons it
     * completes, for this person, are done. Returns how many.
     */
    async quizPassed(formId: string, userId: string) {
      const rows = await db
        .select({ id: courseLessons.id })
        .from(courseLessons)
        .where(
          and(
            eq(courseLessons.quizFormId, formId),
            eq(courseLessons.completeWhen, "quiz"),
          ),
        );
      if (rows.length === 0) return 0;
      const who = await viewerOf(db, userId);
      if (!who) return 0;
      let done = 0;
      for (const row of rows) {
        let found: LearnerLesson;
        try {
          found = await lessonForLearner(row.id, who.viewer, userId);
        } catch (error) {
          // A lesson they can't open, or one not published: not theirs.
          if (error instanceof HTTPException) continue;
          throw error;
        }
        // Opened later, it's completed then (open, above).
        if (!found.released || found.quiz.quizFormId !== formId) continue;
        await writeProgress(found, who.viewer, who.learner, { complete: true });
        done++;
      }
      return done;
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

    /** When a person's clock started in each course (for the viewer). */
    clocksOf(userId: string) {
      return courseClocks(db, userId);
    },

    /**
     * Whether someone may read and take a form as a quiz (the forms
     * service's gate): yes for a form no lesson completes by, and for
     * staff; otherwise only while a lesson it completes is open to them
     * (a free preview, or one they have whose time has come). Signed out,
     * a lesson's quiz is shut.
     */
    async quizOpenTo(formId: string, userId: string | null) {
      const attached = await db
        .select({ pageId: courseLessons.pageId })
        .from(courseLessons)
        .where(
          and(
            eq(courseLessons.quizFormId, formId),
            eq(courseLessons.completeWhen, "quiz"),
          ),
        );
      if (attached.length === 0) return true;
      if (!userId) return false;
      const who = await viewerOf(db, userId);
      if (!who) return false;
      if (who.viewer.staff) return true;
      const locks = await lessons.read();
      return attached.some(
        ({ pageId }) =>
          locks.previews.has(pageId) ||
          !!locks.get(pageId)?.opens?.(who.viewer),
      );
    },

    /**
     * Moves everyone in no cohort into one (Admin → Courses), so a cohort
     * timer counts from its start for them too. Returns how many moved.
     */
    async moveCohortless(courseId: string, cohortId: string) {
      await cohortRow(courseId, cohortId);
      const moved = await db
        .update(courseEnrolments)
        .set({ cohortId })
        .where(
          and(
            eq(courseEnrolments.courseId, courseId),
            isNull(courseEnrolments.cohortId),
          ),
        )
        .returning({ id: courseEnrolments.id });
      lessons.forget();
      return { moved: moved.length, cohorts: await cohortsOf(courseId) };
    },

    /**
     * Turns a course's reminders (the nudge and lesson openings) off or
     * back on for one enrolment, from an email's link. Null for an
     * enrolment that's gone.
     */
    async setReminders(enrolmentId: string, on: boolean) {
      const [saved] = await db
        .update(courseEnrolments)
        .set({
          remindersOffAt: on
            ? null
            : sql`coalesce(${courseEnrolments.remindersOffAt}, ${now().toISOString()}::timestamptz)`,
        })
        .where(eq(courseEnrolments.id, enrolmentId))
        .returning({ courseId: courseEnrolments.courseId });
      if (!saved) return null;
      const row = await rowById(saved.courseId);
      return { course: row.title, on };
    },

    /* Cohorts and students (part B1) ---------------------------------- */

    async cohorts(courseId: string) {
      await rowById(courseId);
      return cohortsOf(courseId);
    },

    async createCohort(courseId: string, raw: CohortInput) {
      const input = cohortInputSchema.parse(raw);
      await rowById(courseId);
      const id = crypto.randomUUID();
      const at = now();
      await db
        .transaction(async (tx) => {
          // One enrolling cohort per course: this one takes over.
          if (input.enrolling)
            await tx
              .update(courseCohorts)
              .set({ enrolling: false, updatedAt: at })
              .where(
                and(
                  eq(courseCohorts.courseId, courseId),
                  eq(courseCohorts.enrolling, true),
                ),
              );
          await tx.insert(courseCohorts).values({
            id,
            courseId,
            name: input.name,
            startsAt: new Date(input.startsAt),
            enrolling: input.enrolling,
            createdAt: at,
            updatedAt: at,
          });
        })
        .catch(enrollingClash);
      lessons.forget();
      return cohortRow(courseId, id);
    },

    async updateCohort(
      courseId: string,
      cohortId: string,
      input: CohortUpdate,
    ) {
      await cohortRow(courseId, cohortId);
      const at = now();
      await db
        .transaction(async (tx) => {
          if (input.enrolling)
            await tx
              .update(courseCohorts)
              .set({ enrolling: false, updatedAt: at })
              .where(
                and(
                  eq(courseCohorts.courseId, courseId),
                  eq(courseCohorts.enrolling, true),
                ),
              );
          await tx
            .update(courseCohorts)
            .set({
              ...(input.name !== undefined ? { name: input.name } : {}),
              ...(input.startsAt !== undefined
                ? { startsAt: new Date(input.startsAt) }
                : {}),
              ...(input.enrolling !== undefined
                ? { enrolling: input.enrolling }
                : {}),
              updatedAt: at,
            })
            .where(
              and(
                eq(courseCohorts.id, cohortId),
                eq(courseCohorts.courseId, courseId),
              ),
            );
        })
        .catch(enrollingClash);
      lessons.forget();
      return cohortRow(courseId, cohortId);
    },

    /** Deletes a cohort; its students stay enrolled, in no cohort. */
    async removeCohort(courseId: string, cohortId: string) {
      await cohortRow(courseId, cohortId);
      await db
        .delete(courseCohorts)
        .where(
          and(
            eq(courseCohorts.id, cohortId),
            eq(courseCohorts.courseId, courseId),
          ),
        );
      lessons.forget();
      return { cohorts: await cohortsOf(courseId) };
    },

    /** The Students tab: who's enrolled, newest first, with their progress. */
    async students(
      courseId: string,
      query: CourseStudentsQuery = {},
      privacy: Privacy = fullView,
    ): Promise<CourseStudents> {
      await rowById(courseId);
      const filters: SQL[] = [eq(courseEnrolments.courseId, courseId)];
      if (query.q) {
        const term = `%${query.q.replace(/[\\%_]/g, (match) => `\\${match}`)}%`;
        filters.push(
          or(ilike(users.name, term), ilike(users.email, term)) as SQL,
        );
        // A read-only account's search matches only the demo's students.
        if (privacy.limitsSearch(query.q))
          filters.push(
            or(
              sampleRow(courseEnrolments.id),
              sampleRow(courseEnrolments.userId),
            ) as SQL,
          );
      }
      if (query.cohort === "none")
        filters.push(isNull(courseEnrolments.cohortId));
      else if (query.cohort)
        filters.push(eq(courseEnrolments.cohortId, query.cohort));
      const where = and(...filters);
      const [rows, [matched], cohorts, outline, quizRows] = await Promise.all([
        db
          .select({
            enrolment: courseEnrolments,
            name: users.name,
            email: users.email,
            certificate: courseCertificates.id,
          })
          .from(courseEnrolments)
          .innerJoin(users, eq(users.id, courseEnrolments.userId))
          .leftJoin(
            courseCertificates,
            eq(courseCertificates.enrolmentId, courseEnrolments.id),
          )
          .where(where)
          .orderBy(desc(courseEnrolments.createdAt), asc(courseEnrolments.id))
          .limit(courseStudentLimit),
        db
          .select({ total: count() })
          .from(courseEnrolments)
          .innerJoin(users, eq(users.id, courseEnrolments.userId))
          .where(where),
        cohortsOf(courseId),
        publishedOutline([courseId]),
        quizLessonRows([courseId]),
      ]);
      const published = (outline.get(courseId) ?? []).flatMap(
        (module) => module.lessons,
      );
      const shown = new Set(published.map((lesson) => lesson.id));
      const quizLessons = quizRows
        .filter((lesson) => shown.has(lesson.id))
        .map((lesson) => ({
          id: lesson.id,
          title: (lesson.published as Published)?.title || lesson.title,
          quizFormId: lesson.formId,
        }));
      const people = rows.map((row) => row.enrolment.userId);
      const [done, tries] = await Promise.all([
        people.length && published.length
          ? db
              .select({
                userId: courseProgress.userId,
                done: sql<number>`count(*)::int`,
              })
              .from(courseProgress)
              .where(
                and(
                  eq(courseProgress.courseId, courseId),
                  inArray(courseProgress.userId, people),
                  inArray(
                    courseProgress.lessonId,
                    published.map((lesson) => lesson.id),
                  ),
                  isNotNull(courseProgress.completedAt),
                ),
              )
              .groupBy(courseProgress.userId)
          : [],
        people.length && quizLessons.length
          ? db
              .select({
                userId: formQuizAttempts.userId,
                formId: formQuizAttempts.formId,
                best: sql<number>`max(${formQuizAttempts.score})::int`,
                passed: sql<boolean>`bool_or(${formQuizAttempts.passed})`,
                attempts: sql<number>`count(*)::int`,
              })
              .from(formQuizAttempts)
              .where(
                and(
                  inArray(formQuizAttempts.userId, people),
                  inArray(
                    formQuizAttempts.formId,
                    quizLessons.map((lesson) => lesson.quizFormId as string),
                  ),
                ),
              )
              .groupBy(formQuizAttempts.userId, formQuizAttempts.formId)
          : [],
      ]);
      return {
        students: rows.map(({ enrolment, name, email, certificate }) => ({
          enrolmentId: enrolment.id,
          userId: enrolment.userId,
          name: privacy.name(name, enrolment.id, enrolment.userId),
          email: privacy.email(email, enrolment.id, enrolment.userId),
          source: enrolment.source as EnrolmentSource,
          cohortId: enrolment.cohortId,
          enrolledAt: enrolment.createdAt.toISOString(),
          lastActiveAt: enrolment.lastActiveAt.toISOString(),
          completedAt: iso(enrolment.completedAt),
          done: done.find((one) => one.userId === enrolment.userId)?.done ?? 0,
          certificate: !!certificate,
          quizzes: quizLessons.flatMap((lesson) => {
            const tried = tries.find(
              (one) =>
                one.userId === enrolment.userId &&
                one.formId === lesson.quizFormId,
            );
            return tried
              ? [
                  {
                    lessonId: lesson.id,
                    best: tried.best,
                    passed: tried.passed,
                    attempts: tried.attempts,
                  },
                ]
              : [];
          }),
        })),
        total: matched?.total ?? 0,
        lessons: published.length,
        cohorts,
        quizLessons: quizLessons.map(({ id, title }) => ({ id, title })),
      };
    },

    /**
     * An admin enrolling someone by their account's email: a grant, so
     * the course opens for them whatever its rules say. Someone already
     * enrolled keeps their progress and becomes an admin's enrolment.
     */
    async enrolStudent(courseId: string, input: StudentEnrolInput) {
      await rowById(courseId);
      const [person] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(sql`lower(${users.email})`, input.email.toLowerCase()));
      if (!person)
        throw new HTTPException(404, {
          message: "No account uses that email. They sign up first.",
        });
      const cohortId =
        input.cohortId === undefined
          ? undefined
          : await checkCohort(courseId, input.cohortId);
      const at = now();
      const [saved] = await db
        .insert(courseEnrolments)
        .values({
          id: crypto.randomUUID(),
          courseId,
          userId: person.id,
          source: "admin",
          createdAt: at,
          lastActiveAt: at,
          cohortId:
            cohortId === undefined ? enrollingCohort(courseId) : cohortId,
        })
        .onConflictDoUpdate({
          target: [courseEnrolments.courseId, courseEnrolments.userId],
          set: {
            source: "admin",
            ...(cohortId !== undefined ? { cohortId } : {}),
          },
        })
        .returning({ id: courseEnrolments.id });
      return { enrolmentId: (saved as { id: string }).id };
    },

    /** Moves someone to one of the course's cohorts, or out of every one. */
    async updateStudent(
      courseId: string,
      enrolmentId: string,
      input: StudentUpdateInput,
    ) {
      const cohortId = await checkCohort(courseId, input.cohortId);
      const [saved] = await db
        .update(courseEnrolments)
        .set({ cohortId })
        .where(
          and(
            eq(courseEnrolments.id, enrolmentId),
            eq(courseEnrolments.courseId, courseId),
          ),
        )
        .returning({ id: courseEnrolments.id });
      if (!saved)
        throw new HTTPException(404, { message: "They aren't enrolled" });
      return { enrolmentId: saved.id };
    },

    /**
     * Takes someone off the course: their enrolment (and an admin's grant)
     * goes; their lesson progress stays for if they come back.
     */
    async removeStudent(courseId: string, enrolmentId: string) {
      const [gone] = await db
        .delete(courseEnrolments)
        .where(
          and(
            eq(courseEnrolments.id, enrolmentId),
            eq(courseEnrolments.courseId, courseId),
          ),
        )
        .returning({ id: courseEnrolments.id });
      if (!gone)
        throw new HTTPException(404, { message: "They aren't enrolled" });
      return { enrolmentId: gone.id };
    },

    /**
     * The courses a person's own grants open: an enrolment that grants
     * (email, an admin's), a store order that stands, or a confirmed email
     * for a course that opens with one.
     */
    grantsOf(user: Learner) {
      return courseGrants(db, user);
    },
  };
}

/** Postgres's missing reference: here, a store bundle holding the course. */
function missingReference(error: unknown) {
  const cause = (error as { cause?: { code?: string } })?.cause;
  return (cause?.code ?? (error as { code?: string })?.code) === "23503";
}

/** Two admins making a cohort the enrolling one at once: the second waits. */
function enrollingClash(error: unknown): never {
  if (isUniqueViolation(error))
    throw new HTTPException(409, {
      message:
        "Another cohort just started taking new enrolments. Reload to see it.",
    });
  throw error;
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
    certificates: sampleCourse.certificates,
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
        chapters: lesson.chapters,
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
