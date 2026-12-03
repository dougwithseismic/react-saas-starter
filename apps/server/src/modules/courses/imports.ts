/*
 * Course import (PRD 99, part C2): a course, or its students, brought over
 * from Kajabi or Teachable.
 *
 * A dry run reads the file and the site and says what applying would do,
 * writing nothing. A course file is applied in one transaction: the course
 * (a draft, new) with its modules and lessons, each lesson a page in its
 * folder. Each carries where it came from (`origin`), so a second run of
 * the same file adds only what's missing. A student file becomes a queued
 * import whose rows are worked through a hundred at a time: the first few
 * hundred in the request, the rest by the server's tick, so a large file
 * never holds a request open. Each row is one person: their account
 * (found by address, or made through Better Auth's own admin API, with no
 * password), their enrolment (source `import`, a grant once their address
 * is verified) and the lessons they'd finished. Unique keys make a re-run
 * add nothing twice. Nobody imported is emailed unless the owner asked for
 * invitations: then each gets one, through the course emails' queue with
 * its suppressions and unsubscribes. A row's name and address are cleared
 * once it's done; nothing here logs a row's contents.
 *
 * Student addresses leave this module in one place only, `studentLabel`,
 * for the dry run's sample (an admin's POST, refused to the read-only demo
 * viewer), and it masks them for a read-only account all the same (PRD 114).
 */
import {
  buildContent,
  type CourseImport,
  type CourseImportCheck,
  type CourseImportCounts,
  type CourseImportInput,
  type CourseImportPlatform,
  type CourseImportRow,
  completedLessonIndexes,
  courseImportLimits,
  courseImportPlatformNames,
  coursePath,
  emptyImportCounts,
  type ImportedCourse,
  type ImportedLesson,
  type ImportedStudent,
  type ImportProblem,
  isLibraryVideo,
  lessonAddress,
  lessonSlug,
  type PageContent,
  parseCourseFile,
  parseStudentFile,
  slugify,
  studentInCourse,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { fullView, type Privacy } from "../../lib/demo-privacy.js";
import type { Logger } from "../../lib/logger.js";
import type { Auth } from "../auth/auth.js";
import { recordFirstVersions } from "../pages/versions.js";
import { freeCourseSlug, freeSlug, lessonArticle } from "./service.js";

const {
  courses,
  courseModules,
  courseLessons,
  courseEnrolments,
  courseProgress,
  courseEmails,
  courseImports,
  courseImportRows,
  pages,
  user: users,
} = schema;

/** Rows a worker takes at once, and how long a hold lasts before another may take over. */
const batch = 100;
const holdMs = 5 * 60_000;

type StudentData = {
  email: string;
  name: string;
  enrolledAt: string | null;
  percent: number | null;
  completedAt: string | null;
  completed: string[];
};
type RowStatus = "queued" | "created" | "unchanged" | "skipped" | "failed";

/**
 * A student as the dry run's sample shows them: their address, masked for
 * a read-only account (PRD 114). The one place an imported person's
 * details are read back out (see the top).
 */
export function studentLabel(
  student: { email: string },
  privacy: Privacy = fullView,
) {
  return privacy.email(student.email);
}

/**
 * Whether an enrolment gets an invitation when the owner asks for them:
 * one an import made, whose student hasn't opened a lesson here yet and
 * hasn't been invited. Someone already learning here never hears "your
 * course has moved".
 */
const invitable = (enrolment: {
  source: string;
  lastLessonId: string | null;
  invited: boolean;
}) =>
  enrolment.source === "import" &&
  !enrolment.lastLessonId &&
  !enrolment.invited;

/**
 * A lesson's page: its video (one that plays here, or a video in the media
 * library, PRD 89), then its words. An event's replay (PRD 102, part B)
 * builds its lesson here too.
 */
export function importedLessonContent(
  lesson: Pick<ImportedLesson, "title" | "text" | "video" | "link">,
  kicker: string,
): PageContent {
  const markdown = [
    lesson.text,
    lesson.link ? `[Watch the video](${lesson.link})` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  return buildContent([
    ...(lesson.video
      ? [
          {
            block: "VideoEmbed" as const,
            name: "Lesson video",
            props: {
              ...(isLibraryVideo(lesson.video)
                ? { src: lesson.video }
                : { url: lesson.video }),
              ratio: "16 / 9",
              title: lesson.title,
              style: {
                desktop: { width: "100%", borderRadius: "var(--radius-m)" },
              },
            },
          },
        ]
      : []),
    lessonArticle(lesson.title, kicker, markdown),
  ]);
}

/** Chunks of a list, for `in (...)` lookups that stay a sensible size. */
function chunks<T>(items: readonly T[], size = 1000) {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size)
    out.push(items.slice(i, i + size));
  return out;
}

const add = (counts: CourseImportCounts, more: Partial<CourseImportCounts>) => {
  for (const [key, value] of Object.entries(more))
    counts[key as keyof CourseImportCounts] += value ?? 0;
  return counts;
};

export function createCourseImports(
  db: Database,
  {
    auth,
    invitesReady,
    emailSetup = "an email provider and EMAIL_FROM",
    appOrigin,
    siteName = async () => "",
    logger,
    inlineRows = courseImportLimits.inline,
    background = true,
    now = () => new Date(),
  }: {
    auth: Pick<Auth, "api">;
    /** Whether course emails can send (email is set up). */
    invitesReady: boolean;
    /** What email still needs, for the provider chosen (`emailSetupHint`). */
    emailSetup?: string;
    appOrigin: string;
    siteName?: () => Promise<string>;
    logger?: Pick<Logger, "warn">;
    inlineRows?: number;
    /** Whether a large file starts on its own; without, only `tick` works it. */
    background?: boolean;
    now?: () => Date;
  },
) {
  const origin = appOrigin.replace(/\/+$/, "");

  async function courseRow(courseId: string) {
    const [row] = await db
      .select({
        id: courses.id,
        slug: courses.slug,
        title: courses.title,
        status: courses.status,
      })
      .from(courses)
      .where(eq(courses.id, courseId));
    if (!row)
      throw new HTTPException(404, { message: "That course doesn't exist" });
    return row;
  }

  /** The course's lessons in outline order: ids and titles (their pages'). */
  async function lessonsOf(courseId: string) {
    return db
      .select({
        id: courseLessons.id,
        title: pages.title,
        published: isNotNull(pages.publishedAt).mapWith(Boolean),
      })
      .from(courseLessons)
      .innerJoin(pages, eq(pages.id, courseLessons.pageId))
      .innerJoin(courseModules, eq(courseModules.id, courseLessons.moduleId))
      .where(eq(courseLessons.courseId, courseId))
      .orderBy(
        asc(courseModules.position),
        asc(courseModules.id),
        asc(courseLessons.position),
        asc(courseLessons.id),
      );
  }

  function readFile(input: CourseImportInput) {
    if (input.kind === "course")
      return {
        kind: "course" as const,
        ...parseCourseFile(input.platform, input.file, { title: input.title }),
      };
    return {
      kind: "students" as const,
      ...parseStudentFile(input.platform, input.file),
    };
  }

  function checkInvite(input: CourseImportInput, course?: { status: string }) {
    if (!input.invite) return;
    if (!invitesReady)
      throw new HTTPException(400, {
        message: `Email isn't set up, so invitations can't be sent. Set ${emailSetup}, or import without them.`,
      });
    // An invitation links to the course, which a draft doesn't show.
    if (course && course.status !== "published")
      throw new HTTPException(400, {
        message:
          "Publish the course before inviting its students, or import them now without invitations.",
      });
  }

  /* Courses ----------------------------------------------------------------- */

  /** What's already here from an earlier import of these courses. */
  async function existing(imported: readonly ImportedCourse[]) {
    const keys = imported.map((course) => course.key);
    const found = keys.length
      ? await db
          .select({ id: courses.id, origin: courses.origin })
          .from(courses)
          .where(inArray(courses.origin, keys))
      : [];
    const byKey = new Map(found.map((row) => [row.origin as string, row.id]));
    const ids = [...byKey.values()];
    const [modules, lessons] = ids.length
      ? await Promise.all([
          db
            .select({
              courseId: courseModules.courseId,
              origin: courseModules.origin,
            })
            .from(courseModules)
            .where(
              and(
                inArray(courseModules.courseId, ids),
                isNotNull(courseModules.origin),
              ),
            ),
          db
            .select({
              courseId: courseLessons.courseId,
              origin: courseLessons.origin,
            })
            .from(courseLessons)
            .where(
              and(
                inArray(courseLessons.courseId, ids),
                isNotNull(courseLessons.origin),
              ),
            ),
        ])
      : [[], []];
    return {
      courseId: (key: string) => byKey.get(key) ?? null,
      hasModule: (courseId: string | null, key: string) =>
        !!courseId &&
        modules.some((row) => row.courseId === courseId && row.origin === key),
      hasLesson: (courseId: string | null, key: string) =>
        !!courseId &&
        lessons.some((row) => row.courseId === courseId && row.origin === key),
    };
  }

  /** The notes each row came with (problems that didn't skip it), by line. */
  function rowNotes(problems: readonly ImportProblem[]) {
    const byLine = new Map<number, string[]>();
    for (const problem of problems) {
      if (problem.skipped) continue;
      const notes = byLine.get(problem.line);
      if (notes) notes.push(problem.message);
      else byLine.set(problem.line, [problem.message]);
    }
    return (line: number) => byLine.get(line)?.join(" ") ?? "";
  }

  async function checkCourses(
    platform: CourseImportPlatform,
    parsed: {
      courses: ImportedCourse[];
      problems: ImportProblem[];
      rows: number;
    },
  ): Promise<CourseImportCheck> {
    const here = await existing(parsed.courses);
    const notesOf = rowNotes(parsed.problems);
    const counts = emptyImportCounts();
    const sample: CourseImportRow[] = [];
    const summaries = parsed.courses.map((course) => {
      const courseId = here.courseId(course.key);
      if (!courseId) counts.courses++;
      let lessons = 0;
      for (const module of course.modules) {
        if (!here.hasModule(courseId, module.key)) counts.modules++;
        for (const lesson of module.lessons) {
          lessons++;
          const known = here.hasLesson(courseId, lesson.key);
          if (known) counts.unchanged++;
          else counts.lessons++;
          if (sample.length < courseImportLimits.sample)
            sample.push({
              line: lesson.line,
              label: lesson.title,
              action: known ? "unchanged" : "create",
              detail: known
                ? "Already imported; left as it is"
                : [
                    `${module.title}${lesson.video ? " · video" : ""}${lesson.minutes ? ` · ${lesson.minutes} min` : ""}${lesson.preview ? " · free preview" : ""}`,
                    notesOf(lesson.line),
                  ]
                    .filter(Boolean)
                    .join(". "),
            });
        }
      }
      return {
        title: course.title,
        courseId,
        modules: course.modules.length,
        lessons,
      };
    });
    counts.skipped = parsed.problems.filter(
      (problem) => problem.skipped,
    ).length;
    return {
      platform,
      kind: "course",
      rows: parsed.rows,
      counts,
      queued: false,
      courses: summaries,
      courseNames: [],
      sample,
      problems: parsed.problems.slice(0, courseImportLimits.problems),
      moreProblems: Math.max(
        0,
        parsed.problems.length - courseImportLimits.problems,
      ),
      invitesReady,
    };
  }

  /**
   * Adds the courses, modules and lessons not here yet, in one
   * transaction. A new course is a draft, and its lessons' pages are
   * published, so publishing the course shows them all at once; a new
   * lesson in a course already on the site is a draft page, for the owner
   * to publish in the editor.
   */
  async function applyCourses(
    tx: Transaction,
    platform: CourseImportPlatform,
    imported: readonly ImportedCourse[],
    problems: readonly ImportProblem[],
    actorId: string,
  ) {
    const counts = emptyImportCounts();
    const rows: {
      line: number;
      status: RowStatus;
      label: string;
      reason: string | null;
    }[] = [];
    let firstCourseId: string | null = null;
    const at = now();
    const notesOf = rowNotes(problems);
    for (const course of imported) {
      const [found] = await tx
        .select({ id: courses.id, slug: courses.slug, status: courses.status })
        .from(courses)
        .where(eq(courses.origin, course.key))
        .for("update");
      let target = found;
      if (!target) {
        const taken = new Set(
          (await tx.select({ slug: courses.slug }).from(courses)).map(
            (row) => row.slug,
          ),
        );
        const slug = freeCourseSlug(slugify(course.title) || "course", taken);
        target = { id: crypto.randomUUID(), slug, status: "draft" };
        await tx.insert(courses).values({
          id: target.id,
          slug,
          title: course.title,
          summary: `Imported from ${courseImportPlatformNames[platform]}.`,
          origin: course.key,
          createdBy: actorId,
          updatedBy: actorId,
          createdAt: at,
          updatedAt: at,
        });
        counts.courses++;
      }
      firstCourseId ??= target.id;
      const live = target.status === "published";
      const known = await tx
        .select({
          id: courseModules.id,
          origin: courseModules.origin,
          position: courseModules.position,
        })
        .from(courseModules)
        .where(eq(courseModules.courseId, target.id));
      const knownLessons = await tx
        .select({
          origin: courseLessons.origin,
          moduleId: courseLessons.moduleId,
          position: courseLessons.position,
        })
        .from(courseLessons)
        .where(eq(courseLessons.courseId, target.id));
      const lessonOrigins = new Set(knownLessons.map((row) => row.origin));
      const takenNames = new Set(
        (
          await tx
            .select({ slug: pages.slug })
            .from(pages)
            .where(
              sql`starts_with(${pages.slug}, ${`courses/${target.slug}/`})`,
            )
        ).map((row) => lessonAddress(row.slug)?.lesson ?? row.slug),
      );
      let nextModule =
        known.reduce((most, row) => Math.max(most, row.position), -1) + 1;
      const newPages: (typeof pages.$inferInsert)[] = [];
      const newLessons: (typeof courseLessons.$inferInsert)[] = [];
      for (const [m, module] of course.modules.entries()) {
        let moduleId = known.find((row) => row.origin === module.key)?.id;
        if (!moduleId) {
          moduleId = crypto.randomUUID();
          await tx.insert(courseModules).values({
            id: moduleId,
            courseId: target.id,
            title: module.title,
            position: nextModule++,
            origin: module.key,
          });
          counts.modules++;
        }
        let nextLesson =
          knownLessons
            .filter((row) => row.moduleId === moduleId)
            .reduce((most, row) => Math.max(most, row.position), -1) + 1;
        for (const [l, lesson] of module.lessons.entries()) {
          if (lessonOrigins.has(lesson.key)) {
            counts.unchanged++;
            rows.push({
              line: lesson.line,
              status: "unchanged",
              label: lesson.title,
              reason: null,
            });
            continue;
          }
          const name = freeSlug(slugify(lesson.title) || "lesson", takenNames);
          takenNames.add(name);
          const pageId = crypto.randomUUID();
          const content = importedLessonContent(
            lesson,
            `Module ${m + 1} · Lesson ${l + 1}`,
          );
          const copy = { title: lesson.title, description: "", content };
          newPages.push({
            id: pageId,
            slug: lessonSlug(target.slug, name),
            ...copy,
            published: live ? null : copy,
            publishedAt: live ? null : at,
            updatedBy: actorId,
            createdAt: at,
            updatedAt: at,
          });
          newLessons.push({
            id: crypto.randomUUID(),
            courseId: target.id,
            moduleId,
            pageId,
            position: nextLesson++,
            preview: lesson.preview,
            minutes: lesson.minutes,
            origin: lesson.key,
          });
          counts.lessons++;
          const note = notesOf(lesson.line);
          rows.push({
            line: lesson.line,
            status: "created",
            label: lesson.title,
            reason:
              [live ? "Added as a draft: publish it in the editor." : "", note]
                .filter(Boolean)
                .join(" ") || null,
          });
        }
      }
      if (newPages.length) {
        const inserted = await tx.insert(pages).values(newPages).returning({
          id: pages.id,
          slug: pages.slug,
          published: pages.published,
        });
        await recordFirstVersions(tx, inserted, { actorId, at });
        await tx.insert(courseLessons).values(newLessons);
        await tx
          .update(courses)
          .set({ updatedAt: at, updatedBy: actorId })
          .where(eq(courses.id, target.id));
      }
    }
    for (const problem of problems)
      if (problem.skipped) {
        counts.skipped++;
        rows.push({
          line: problem.line,
          status: "skipped",
          label: `Line ${problem.line}`,
          reason: problem.message,
        });
      }
    return { counts, rows, courseId: firstCourseId };
  }

  /* Students ---------------------------------------------------------------- */

  const dataOf = (student: ImportedStudent): StudentData => ({
    email: student.email,
    name: student.name,
    enrolledAt: student.enrolledAt?.toISOString() ?? null,
    percent: student.percent,
    completedAt: student.completedAt?.toISOString() ?? null,
    completed: student.completed,
  });

  /** People already here, by address, and their place in the course. */
  async function peopleOf(courseId: string, emails: readonly string[]) {
    const people = new Map<string, { id: string; emailVerified: boolean }>();
    for (const part of chunks(emails))
      for (const row of await db
        .select({
          id: users.id,
          email: users.email,
          emailVerified: users.emailVerified,
        })
        .from(users)
        .where(inArray(sql`lower(${users.email})`, part)))
        people.set(row.email.toLowerCase(), row);
    const ids = [...people.values()].map((person) => person.id);
    const enrolled = new Map<
      string,
      { completedAt: Date | null; invitable: boolean }
    >();
    const done = new Map<string, Set<string>>();
    for (const part of chunks(ids)) {
      for (const row of await db
        .select({
          userId: courseEnrolments.userId,
          completedAt: courseEnrolments.completedAt,
          source: courseEnrolments.source,
          lastLessonId: courseEnrolments.lastLessonId,
          invited: sql<boolean>`exists (select 1 from ${courseEmails} where ${courseEmails.enrolmentId} = ${courseEnrolments.id} and ${courseEmails.kind} = 'invite')`,
        })
        .from(courseEnrolments)
        .where(
          and(
            eq(courseEnrolments.courseId, courseId),
            inArray(courseEnrolments.userId, part),
          ),
        ))
        enrolled.set(row.userId, {
          completedAt: row.completedAt,
          invitable: invitable(row),
        });
      for (const row of await db
        .select({
          userId: courseProgress.userId,
          lessonId: courseProgress.lessonId,
        })
        .from(courseProgress)
        .where(
          and(
            eq(courseProgress.courseId, courseId),
            inArray(courseProgress.userId, part),
            isNotNull(courseProgress.completedAt),
          ),
        )) {
        const set = done.get(row.userId) ?? new Set<string>();
        set.add(row.lessonId);
        done.set(row.userId, set);
      }
    }
    return { people, enrolled, done };
  }

  async function checkStudents(
    input: CourseImportInput,
    parsed: ReturnType<typeof parseStudentFile>,
    privacy: Privacy,
  ): Promise<CourseImportCheck> {
    const course = await courseRow(input.courseId as string);
    checkInvite(input, course);
    const lessons = await lessonsOf(course.id);
    const titles = lessons.map((lesson) => lesson.title);
    const match = parsed.hasCourse ? (input.match ?? "") : "";
    const inCourse = parsed.students.filter((student) =>
      studentInCourse(student, match),
    );
    const { people, enrolled, done } = await peopleOf(
      course.id,
      inCourse.map((student) => student.email),
    );
    const counts = emptyImportCounts();
    const sample: CourseImportRow[] = [];
    for (const student of parsed.students) {
      const row = (action: CourseImportRow["action"], detail: string) => {
        if (sample.length < courseImportLimits.sample)
          sample.push({
            line: student.line,
            label: studentLabel(student, privacy),
            action,
            detail,
          });
      };
      if (!studentInCourse(student, match)) {
        counts.skipped++;
        row("skip", `Not in "${match}"`);
        continue;
      }
      const person = people.get(student.email);
      const already = person ? enrolled.get(person.id) : undefined;
      const indexes = completedLessonIndexes(student, titles);
      const had = person ? (done.get(person.id) ?? new Set()) : new Set();
      const more = indexes.filter(
        (index) => !had.has(lessons[index]?.id),
      ).length;
      const finishes =
        lessons.length > 0 &&
        indexes.length === lessons.length &&
        !already?.completedAt;
      if (!person) counts.accounts++;
      if (!already) counts.enrolments++;
      counts.progress += more;
      if (finishes) counts.completed++;
      const invites = input.invite && (!already || already.invitable);
      if (invites) counts.invited++;
      const progress = lessons.length
        ? `${indexes.length} of ${lessons.length} ${lessons.length === 1 ? "lesson" : "lessons"} done`
        : "no lessons yet";
      if (already && !more && !finishes && !invites) {
        counts.unchanged++;
        row("unchanged", "Already enrolled; nothing new to carry over");
      } else
        row(
          already ? "update" : "create",
          [
            person
              ? already
                ? "Already enrolled"
                : "Has an account"
              : "New account",
            already
              ? `${more} more ${more === 1 ? "lesson" : "lessons"} done`
              : progress,
            person && !person.emailVerified
              ? "opens once they verify their address"
              : "",
            invites ? "invited" : "",
          ]
            .filter(Boolean)
            .join(", "),
        );
    }
    counts.skipped += parsed.problems.filter(
      (problem) => problem.skipped,
    ).length;
    return {
      platform: input.platform,
      kind: "students",
      rows: parsed.rows,
      counts,
      queued: inCourse.length > inlineRows,
      courses: [
        {
          title: course.title,
          courseId: course.id,
          modules: 0,
          lessons: lessons.length,
        },
      ],
      courseNames: parsed.courseNames,
      sample,
      problems: parsed.problems.slice(0, courseImportLimits.problems),
      moreProblems: Math.max(
        0,
        parsed.problems.length - courseImportLimits.problems,
      ),
      invitesReady,
    };
  }

  /** Their account: the one at the address, or a new one through Better Auth (no password). */
  async function accountOf(data: StudentData) {
    const find = async () => {
      const [row] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(sql`lower(${users.email})`, data.email));
      return row?.id ?? null;
    };
    const known = await find();
    if (known) return { id: known, created: false };
    try {
      const made = await auth.api.createUser({
        body: {
          email: data.email,
          name: data.name || data.email.split("@")[0] || data.email,
        },
      });
      return { id: made.user.id, created: true };
    } catch (error) {
      // Signed up a moment ago, between the lookup and here.
      const again = await find();
      if (again) return { id: again, created: false };
      throw error;
    }
  }

  async function inviteMessage(course: { slug: string; title: string }) {
    const name = (await siteName()) || "We";
    const path = coursePath(course.slug);
    return {
      subject: `${course.title} has moved`,
      body: `${name} now hosts ${course.title}, and your place came with you, with the lessons you'd finished. Sign in with this email address to carry on: ask for a sign-in link, or set a password with "Forgot password".`,
      url: `${origin}/sign-in?redirect=${encodeURIComponent(path)}`,
    };
  }

  /** One person: account, enrolment, progress and, if asked, an invitation. */
  async function importStudent(
    course: { id: string; slug: string; title: string },
    lessons: { id: string; title: string; published: boolean }[],
    data: StudentData,
    invite: Awaited<ReturnType<typeof inviteMessage>> | null,
  ): Promise<{ status: RowStatus; counts: Partial<CourseImportCounts> }> {
    const at = now();
    const account = await accountOf(data);
    const counts: Partial<CourseImportCounts> = {
      accounts: account.created ? 1 : 0,
    };
    const enrolledAt = data.enrolledAt ? new Date(data.enrolledAt) : at;
    const [made] = await db
      .insert(courseEnrolments)
      .values({
        id: crypto.randomUUID(),
        courseId: course.id,
        userId: account.id,
        source: "import",
        createdAt: enrolledAt,
        lastActiveAt: enrolledAt,
      })
      .onConflictDoNothing()
      .returning({
        id: courseEnrolments.id,
        source: courseEnrolments.source,
        lastLessonId: courseEnrolments.lastLessonId,
      });
    const [enrolment] = made
      ? [made]
      : await db
          .select({
            id: courseEnrolments.id,
            source: courseEnrolments.source,
            lastLessonId: courseEnrolments.lastLessonId,
          })
          .from(courseEnrolments)
          .where(
            and(
              eq(courseEnrolments.courseId, course.id),
              eq(courseEnrolments.userId, account.id),
            ),
          );
    if (made) counts.enrolments = 1;
    const indexes = completedLessonIndexes(
      {
        percent: data.percent,
        completed: data.completed,
        completedAt: data.completedAt ? new Date(data.completedAt) : null,
      },
      lessons.map((lesson) => lesson.title),
    );
    const finishedAt = data.completedAt ? new Date(data.completedAt) : at;
    if (indexes.length) {
      // Never unticks: a lesson they'd finished here stays as it was.
      const marked = await db
        .insert(courseProgress)
        .values(
          indexes.map((index) => ({
            userId: account.id,
            lessonId: (lessons[index] as { id: string }).id,
            courseId: course.id,
            completedAt: finishedAt,
            firstCompletedAt: finishedAt,
            updatedAt: at,
          })),
        )
        .onConflictDoUpdate({
          target: [courseProgress.userId, courseProgress.lessonId],
          set: {
            completedAt: sql`coalesce(${courseProgress.completedAt}, excluded.completed_at)`,
            firstCompletedAt: sql`coalesce(${courseProgress.firstCompletedAt}, excluded.first_completed_at)`,
            updatedAt: at,
          },
          setWhere: isNull(courseProgress.completedAt),
        })
        .returning({ lessonId: courseProgress.lessonId });
      counts.progress = marked.length;
    }
    // Every published lesson done: the course is, as of when they finished it.
    const done = new Set(indexes);
    if (
      enrolment &&
      lessons.some((lesson) => lesson.published) &&
      lessons.every((lesson, index) => !lesson.published || done.has(index))
    ) {
      const finished = await db
        .update(courseEnrolments)
        .set({ completedAt: finishedAt, firstCompletedAt: finishedAt })
        .where(
          and(
            eq(courseEnrolments.id, enrolment.id),
            isNull(courseEnrolments.completedAt),
          ),
        )
        .returning({ id: courseEnrolments.id });
      counts.completed = finished.length;
      // Finished elsewhere: claimed as skipped, so "You finished" never goes.
      if (finished.length)
        await db
          .insert(courseEmails)
          .values({
            id: crypto.randomUUID(),
            enrolmentId: enrolment.id,
            kind: "completed",
            key: "",
            status: "skipped",
            createdAt: at,
          })
          .onConflictDoNothing();
    }
    if (invite && enrolment && invitable({ ...enrolment, invited: false })) {
      // Claimed once per enrolment, so a re-run never sends a second.
      const sent = await db
        .insert(courseEmails)
        .values({
          id: crypto.randomUUID(),
          enrolmentId: enrolment.id,
          kind: "invite",
          key: "",
          status: "retry",
          message: invite,
          tries: 0,
          nextAt: at,
          createdAt: at,
        })
        .onConflictDoNothing()
        .returning({ id: courseEmails.id });
      counts.invited = sent.length;
    }
    const changed =
      (counts.accounts ?? 0) +
      (counts.enrolments ?? 0) +
      (counts.progress ?? 0) +
      (counts.completed ?? 0) +
      (counts.invited ?? 0);
    if (!changed) counts.unchanged = 1;
    return { status: changed ? "created" : "unchanged", counts };
  }

  /**
   * Works through one queued import (or one whose worker stopped), a
   * hundred rows at a time, until it's done. Returns whether it took one.
   */
  async function workOne() {
    const at = now();
    const [held] = await db
      .update(courseImports)
      .set({ status: "running", lockedAt: at })
      .where(
        eq(
          courseImports.id,
          sql`(select ${courseImports.id} from ${courseImports} where ${or(
            eq(courseImports.status, "queued"),
            and(
              eq(courseImports.status, "running"),
              lt(courseImports.lockedAt, new Date(at.getTime() - holdMs)),
            ),
          )} order by ${courseImports.createdAt} limit 1 for update skip locked)`,
        ),
      )
      .returning();
    if (!held) return false;
    try {
      await runImport(held);
    } catch (error) {
      logger?.warn(
        {
          errorName: error instanceof Error ? error.name : "Error",
          importId: held.id,
        },
        "A course import stopped; the next tick picks it up again",
      );
    }
    return true;
  }

  async function runImport(held: typeof courseImports.$inferSelect) {
    const counts = {
      ...emptyImportCounts(),
      ...held.counts,
    } as CourseImportCounts;
    if (!held.courseId) {
      await db
        .update(courseImports)
        .set({ status: "failed", finishedAt: now(), lockedAt: null })
        .where(eq(courseImports.id, held.id));
      await db
        .update(courseImportRows)
        .set({
          status: "failed",
          reason: "The course was deleted before this row was imported.",
          data: null,
        })
        .where(
          and(
            eq(courseImportRows.importId, held.id),
            eq(courseImportRows.status, "queued"),
          ),
        );
      return;
    }
    const course = await courseRow(held.courseId);
    const lessons = await lessonsOf(course.id);
    const invite =
      held.invite && invitesReady && course.status === "published"
        ? await inviteMessage(course)
        : null;
    for (;;) {
      const rows = await db
        .select({ line: courseImportRows.line, data: courseImportRows.data })
        .from(courseImportRows)
        .where(
          and(
            eq(courseImportRows.importId, held.id),
            eq(courseImportRows.status, "queued"),
          ),
        )
        .orderBy(asc(courseImportRows.line))
        .limit(batch);
      if (!rows.length) break;
      for (const row of rows) {
        let status: RowStatus;
        let reason: string | null = null;
        try {
          const done = await importStudent(
            course,
            lessons,
            row.data as StudentData,
            invite,
          );
          status = done.status;
          add(counts, done.counts);
        } catch (error) {
          status = "failed";
          counts.failed++;
          reason =
            error instanceof HTTPException ||
            (error as { status?: unknown })?.status
              ? "Their account couldn't be made. Check the address and import the row again."
              : "Something went wrong with this row. Import the file again to retry it.";
          logger?.warn(
            {
              errorName: error instanceof Error ? error.name : "Error",
              importId: held.id,
              line: row.line,
            },
            "A course import row failed",
          );
        }
        await db
          .update(courseImportRows)
          .set({
            status,
            data: null,
            ...(reason ? { reason } : {}),
          })
          .where(
            and(
              eq(courseImportRows.importId, held.id),
              eq(courseImportRows.line, row.line),
            ),
          );
      }
      await db
        .update(courseImports)
        .set({ counts, lockedAt: now() })
        .where(eq(courseImports.id, held.id));
    }
    await db
      .update(courseImports)
      .set({ status: "done", counts, finishedAt: now(), lockedAt: null })
      .where(eq(courseImports.id, held.id));
  }

  let working = false;
  /** Starts the worker in the background, unless it's running here already. */
  function kick() {
    if (working) return;
    working = true;
    void (async () => {
      try {
        while (await workOne()) {}
      } catch (error) {
        logger?.warn(
          { errorName: error instanceof Error ? error.name : "Error" },
          "Course imports failed; the next tick retries",
        );
      } finally {
        working = false;
      }
    })();
  }

  async function report(id: string): Promise<CourseImport> {
    const [row] = await db
      .select({
        id: courseImports.id,
        platform: courseImports.platform,
        kind: courseImports.kind,
        status: courseImports.status,
        courseId: courseImports.courseId,
        courseTitle: courses.title,
        total: courseImports.total,
        counts: courseImports.counts,
        invite: courseImports.invite,
        createdAt: courseImports.createdAt,
        finishedAt: courseImports.finishedAt,
      })
      .from(courseImports)
      .leftJoin(courses, eq(courses.id, courseImports.courseId))
      .where(eq(courseImports.id, id));
    if (!row)
      throw new HTTPException(404, { message: "That import doesn't exist" });
    const [[done], problems, [more]] = await Promise.all([
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(courseImportRows)
        .where(
          and(
            eq(courseImportRows.importId, id),
            sql`${courseImportRows.status} <> 'queued'`,
          ),
        ),
      db
        .select({
          line: courseImportRows.line,
          status: courseImportRows.status,
          reason: courseImportRows.reason,
          data: courseImportRows.data,
        })
        .from(courseImportRows)
        .where(
          and(
            eq(courseImportRows.importId, id),
            isNotNull(courseImportRows.reason),
          ),
        )
        .orderBy(asc(courseImportRows.line))
        .limit(courseImportLimits.problems),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(courseImportRows)
        .where(
          and(
            eq(courseImportRows.importId, id),
            isNotNull(courseImportRows.reason),
          ),
        ),
    ]);
    return {
      ...summaryOf(row),
      done: done?.count ?? 0,
      problems: problems.map((one) => ({
        line: one.line,
        // A course's lessons keep their titles; a student is their line.
        label:
          (one.data as { label?: string } | null)?.label ?? `Line ${one.line}`,
        action:
          one.status === "failed"
            ? "error"
            : one.status === "skipped"
              ? "skip"
              : one.status === "unchanged"
                ? "unchanged"
                : "create",
        detail: one.reason ?? "",
      })),
      moreProblems: Math.max(0, (more?.count ?? 0) - problems.length),
    };
  }

  function summaryOf(row: {
    id: string;
    platform: string;
    kind: string;
    status: string;
    courseId: string | null;
    courseTitle: string | null;
    total: number;
    counts: Record<string, number>;
    invite: boolean;
    createdAt: Date;
    finishedAt: Date | null;
  }) {
    return {
      id: row.id,
      platform: row.platform as CourseImport["platform"],
      kind: row.kind as CourseImport["kind"],
      status: row.status as CourseImport["status"],
      courseId: row.courseId,
      courseTitle: row.courseTitle,
      total: row.total,
      counts: { ...emptyImportCounts(), ...row.counts },
      invite: row.invite,
      createdAt: row.createdAt.toISOString(),
      finishedAt: row.finishedAt?.toISOString() ?? null,
    };
  }

  return {
    /**
     * The dry run: what applying would do. Writes nothing. `privacy` masks
     * the students' addresses for a read-only account.
     */
    async check(
      input: CourseImportInput,
      privacy: Privacy = fullView,
    ): Promise<CourseImportCheck> {
      checkInvite(input);
      const parsed = readFile(input);
      if (parsed.kind === "course") return checkCourses(input.platform, parsed);
      return checkStudents(input, parsed, privacy);
    },

    /**
     * Applies a file. A course file is done before this answers; a
     * student file is too when it's small, and otherwise answers queued
     * while the server works through it.
     */
    async apply(
      input: CourseImportInput,
      actorId: string,
    ): Promise<CourseImport> {
      checkInvite(input);
      const parsed = readFile(input);
      const id = crypto.randomUUID();
      const at = now();
      if (parsed.kind === "course") {
        if (!parsed.courses.length)
          throw new HTTPException(400, {
            message:
              parsed.problems[0]?.message ??
              "There are no lessons in that file.",
          });
        await db.transaction(async (tx) => {
          const done = await applyCourses(
            tx,
            input.platform,
            parsed.courses,
            parsed.problems,
            actorId,
          );
          await tx.insert(courseImports).values({
            id,
            kind: "course",
            platform: input.platform,
            courseId: done.courseId,
            status: "done",
            total: done.rows.length,
            counts: done.counts,
            createdBy: actorId,
            createdAt: at,
            finishedAt: at,
          });
          for (const part of chunks(done.rows))
            await tx
              .insert(courseImportRows)
              .values(
                part.map((row) => ({
                  importId: id,
                  line: row.line,
                  status: row.status,
                  reason: row.reason,
                  data: { label: row.label },
                })),
              )
              .onConflictDoNothing();
        });
        return report(id);
      }
      const course = await courseRow(input.courseId as string);
      checkInvite(input, course);
      const match = parsed.hasCourse ? (input.match ?? "") : "";
      const rows: (typeof courseImportRows.$inferInsert)[] = [];
      const counts = emptyImportCounts();
      const notesOf = rowNotes(parsed.problems);
      for (const student of parsed.students) {
        const notes = notesOf(student.line);
        if (!studentInCourse(student, match)) {
          counts.skipped++;
          rows.push({
            importId: id,
            line: student.line,
            status: "skipped",
            reason: `Not in "${match}".`,
          });
        } else
          rows.push({
            importId: id,
            line: student.line,
            status: "queued",
            data: dataOf(student),
            reason: notes || null,
          });
      }
      for (const problem of parsed.problems)
        if (problem.skipped) {
          counts.skipped++;
          rows.push({
            importId: id,
            line: problem.line,
            status: "skipped",
            reason: problem.message,
          });
        }
      if (!parsed.students.length)
        throw new HTTPException(400, {
          message:
            parsed.problems[0]?.message ??
            "There are no students in that file.",
        });
      const inline =
        rows.filter((row) => row.status === "queued").length <= inlineRows;
      const [held] = await db.transaction(async (tx) => {
        const made = await tx
          .insert(courseImports)
          .values({
            id,
            kind: "students",
            platform: input.platform,
            courseId: course.id,
            // A small file is held by this request, which does it now.
            status: inline ? "running" : "queued",
            lockedAt: inline ? at : null,
            invite: input.invite,
            total: rows.length,
            counts,
            createdBy: actorId,
            createdAt: at,
          })
          .returning();
        for (const part of chunks(rows))
          await tx.insert(courseImportRows).values(part).onConflictDoNothing();
        return made;
      });
      if (inline && held) await runImport(held);
      else if (background) kick();
      return report(id);
    },

    /** An import's progress and its report. */
    get: report,

    /** The latest imports, newest first. */
    async list() {
      const rows = await db
        .select({
          id: courseImports.id,
          platform: courseImports.platform,
          kind: courseImports.kind,
          status: courseImports.status,
          courseId: courseImports.courseId,
          courseTitle: courses.title,
          total: courseImports.total,
          counts: courseImports.counts,
          invite: courseImports.invite,
          createdAt: courseImports.createdAt,
          finishedAt: courseImports.finishedAt,
          done: sql<number>`(select count(*)::int from ${courseImportRows} where ${courseImportRows.importId} = ${courseImports.id} and ${courseImportRows.status} <> 'queued')`,
        })
        .from(courseImports)
        .leftJoin(courses, eq(courses.id, courseImports.courseId))
        .orderBy(desc(courseImports.createdAt))
        .limit(20);
      return {
        imports: rows.map((row) => ({ ...summaryOf(row), done: row.done })),
      };
    },

    /**
     * The server's tick: works through queued imports, and any a stopped
     * worker left, until none is left. Returns how many it took.
     */
    async tick() {
      let took = 0;
      while (await workOne()) took++;
      return took;
    },

    /** Starts the background worker (after a request queues a large file). */
    kick,
  };
}
export type CourseImports = ReturnType<typeof createCourseImports>;
