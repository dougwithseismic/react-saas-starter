import { sql } from "drizzle-orm";
import {
  boolean,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { forms } from "./forms.js";
import { pages } from "./pages.js";

const at = (name: string) => timestamp(name, { withTimezone: true });
// releaseRuleSchema in @repo/contracts (PRD 99, part B1): when a module or
// lesson opens. Null opens it when someone enrols.
type ReleaseRule =
  | { after: "enrolment" | "cohort"; days: number }
  | { after: "date"; at: string };

// Courses (PRD 99, part A). Shapes are in packages/contracts/src/courses.ts;
// the server parses them on the way in. A lesson is a page (in the course's
// folder, `courses/<course>/<lesson>`); the rows here hold its place in the
// outline and what only a lesson has.

// A course: its details, who may take it, and whether it's on the site.
export const courses = pgTable(
  "courses",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    title: text("title").notNull(),
    summary: text("summary").notNull().default(""),
    // Markdown, for the course page's introduction.
    about: text("about").notNull().default(""),
    cover: jsonb("cover").$type<{ src: string; alt: string } | null>(),
    // Author profiles' ids (`/authors/<slug>`), in order.
    teachers: jsonb("teachers").$type<string[]>().notNull().default([]),
    outcomes: jsonb("outcomes").$type<string[]>().notNull().default([]),
    faq: jsonb("faq")
      .$type<{ question: string; answer: string }[]>()
      .notNull()
      .default([]),
    // What the completion screen offers next.
    followUp: jsonb("follow_up").$type<{
      heading: string;
      text: string;
      label: string;
      href: string;
    } | null>(),
    // Whoever finishes it can get a certificate of completion (part B2).
    certificates: boolean("certificates").notNull().default(false),
    // Members with access comment under its lessons (PRD 101, part B),
    // while comments are on for the site.
    comments: boolean("comments").notNull().default(true),
    seoTitle: text("seo_title").notNull().default(""),
    seoDescription: text("seo_description").notNull().default(""),
    // draft or published.
    status: text("status").notNull().default("draft"),
    // { free, email, plans, feature }: who may open its lessons.
    access: jsonb("access").notNull().default({}),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    updatedBy: text("updated_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
    // When it first went on the site.
    publishedAt: at("published_at"),
    // Where it came from (part C2): `kajabi:<course>` or
    // `teachable:<course>`, so importing the same file again finds it.
    origin: text("origin"),
    // PRD 156, part C2: the design its page is drawn with (a course
    // design's page). Null is the default, whichever that is; deleting the
    // design moves it to the default.
    designId: text("design_id").references(() => pages.id, {
      onDelete: "set null",
    }),
  },
  (t) => [
    index("courses_status_idx").on(t.status, t.updatedAt),
    index("courses_design_idx").on(t.designId),
    uniqueIndex("courses_origin_idx")
      .on(t.origin)
      .where(sql`${t.origin} is not null`),
  ],
);

// A course's modules, in order.
export const courseModules = pgTable(
  "course_modules",
  {
    id: text("id").primaryKey(),
    courseId: text("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    position: integer("position").notNull().default(0),
    // When its lessons open (part B1); a lesson's own rule wins.
    release: jsonb("release").$type<ReleaseRule | null>(),
    // Where it came from (part C2), unique in its course.
    origin: text("origin"),
  },
  (t) => [
    index("course_modules_course_idx").on(t.courseId, t.position),
    uniqueIndex("course_modules_origin_idx")
      .on(t.courseId, t.origin)
      .where(sql`${t.origin} is not null`),
    // For lessons' (module, course) key: a lesson's module is its course's.
    unique("course_modules_id_course_unique").on(t.id, t.courseId),
  ],
);

// A lesson: its page, its place in a module, and its lesson settings.
// Deleting the page deletes the lesson. A module with lessons can't be
// deleted: they're moved or deleted first, never swept away with it.
export const courseLessons = pgTable(
  "course_lessons",
  {
    id: text("id").primaryKey(),
    courseId: text("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    moduleId: text("module_id").notNull(),
    pageId: text("page_id")
      .notNull()
      .unique()
      .references(() => pages.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
    // Open to anyone, signed in or not.
    preview: boolean("preview").notNull().default(false),
    // The admin's estimate of its length.
    minutes: integer("minutes"),
    // When it opens (part B1); null follows its module's rule.
    release: jsonb("release").$type<ReleaseRule | null>(),
    // marked (ticked, or most of its video watched) or quiz (passing the
    // form in quiz mode below completes it).
    completeWhen: text("complete_when").notNull().default("marked"),
    quizFormId: text("quiz_form_id").references(() => forms.id, {
      onDelete: "set null",
    }),
    // Where the lesson came from (part C2), unique in its course:
    // `kajabi:<course>/<module>/<lesson>` or `teachable:...` for an
    // import. A recording that becomes a lesson later can name its own
    // source the same way (`replay:<id>`), so bringing it in twice finds
    // the first.
    origin: text("origin"),
    // Its video's chapters (PRD 128), in order: where each starts, in
    // seconds, and its title.
    chapters: jsonb("chapters")
      .$type<{ at: number; title: string }[]>()
      .notNull()
      .default([]),
  },
  (t) => [
    index("course_lessons_module_idx").on(t.moduleId, t.position),
    uniqueIndex("course_lessons_origin_idx")
      .on(t.courseId, t.origin)
      .where(sql`${t.origin} is not null`),
    index("course_lessons_course_idx").on(t.courseId),
    // Checked at the end of the statement, so a course's own delete still
    // takes its modules and lessons together.
    foreignKey({
      name: "course_lessons_module_fk",
      columns: [t.moduleId, t.courseId],
      foreignColumns: [courseModules.id, courseModules.courseId],
    }).onDelete("no action"),
  ],
);

// A cohort (part B1): a class that starts together, on its own date.
// Lessons timed "N days after the cohort starts" open from it for its
// members only. New enrolments join the course's enrolling cohort.
export const courseCohorts = pgTable(
  "course_cohorts",
  {
    id: text("id").primaryKey(),
    courseId: text("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    startsAt: at("starts_at").notNull(),
    enrolling: boolean("enrolling").notNull().default(false),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("course_cohorts_course_idx").on(t.courseId, t.startsAt),
    // One enrolling cohort per course.
    uniqueIndex("course_cohorts_enrolling_idx")
      .on(t.courseId)
      .where(sql`${t.enrolling}`),
  ],
);

// Someone taking a course: once per person and course, from the first
// lesson they open with access (or an admin's enrolment). Kept when their
// access ends, so their progress waits for it to come back.
export const courseEnrolments = pgTable(
  "course_enrolments",
  {
    id: text("id").primaryKey(),
    courseId: text("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    // free, email, plan, admin, purchase or bundle.
    source: text("source").notNull(),
    // The last lesson they had open, for Continue.
    lastLessonId: text("last_lesson_id"),
    createdAt: at("created_at").defaultNow().notNull(),
    lastActiveAt: at("last_active_at").defaultNow().notNull(),
    // Every lesson done; cleared when one is unticked.
    completedAt: at("completed_at"),
    // The first time, which stays: the completion is counted once.
    firstCompletedAt: at("first_completed_at"),
    // Their cohort (part B1), always one of the course's; the service
    // checks it.
    cohortId: text("cohort_id").references(() => courseCohorts.id, {
      onDelete: "set null",
    }),
    // When they turned off this course's reminders (the nudge and lesson
    // openings) from an email's link (part B1); null while they're on.
    remindersOffAt: at("reminders_off_at"),
  },
  (t) => [
    uniqueIndex("course_enrolments_member_idx").on(t.courseId, t.userId),
    index("course_enrolments_user_idx").on(t.userId),
    index("course_enrolments_cohort_idx").on(t.cohortId),
    // The course emails' windows (part B1): welcomes and openings by when
    // people enrolled, nudges by when the unfinished were last here, and
    // completions by when they finished.
    index("course_enrolments_created_idx").on(t.createdAt),
    index("course_enrolments_quiet_idx")
      .on(t.lastActiveAt)
      .where(sql`${t.completedAt} is null`),
    index("course_enrolments_completed_idx").on(t.completedAt),
  ],
);

// The course emails (part B1), one row per email: claimed before it's
// sent, so a second run or a second server finds the claim and sends
// nothing. welcome and completed once per enrolment; lesson once per
// enrolment and opening (the key is when the lessons opened, so a module's
// lessons opening together are one email); nudge once per spell without a
// visit (the key is when they were last active). Rows older than 180 days
// are pruned daily.
export const courseEmails = pgTable(
  "course_emails",
  {
    id: text("id").primaryKey(),
    enrolmentId: text("enrolment_id")
      .notNull()
      .references(() => courseEnrolments.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    key: text("key").notNull().default(""),
    // claimed (being sent), sent, retry (the provider was busy or the send was
    // cut off: tried again at next_at), failed (refused, or out of tries)
    // or skipped (they'd lost the course, or had nothing open to pick up).
    // Neither of the last two is tried again.
    status: text("status").notNull().default("claimed"),
    // The email as it was written, so a retry sends the same one.
    message: jsonb("message").$type<{
      subject: string;
      body: string;
      url: string;
      unsubscribeUrl?: string;
    }>(),
    // Sends tried, at most three, and when the last one began.
    tries: integer("tries").notNull().default(0),
    triedAt: at("tried_at"),
    nextAt: at("next_at"),
    createdAt: at("created_at").defaultNow().notNull(),
    sentAt: at("sent_at"),
  },
  (t) => [
    uniqueIndex("course_emails_claim_idx").on(t.enrolmentId, t.kind, t.key),
    // The openings already claimed, by kind and date, and the prune.
    index("course_emails_kind_idx").on(t.kind, t.createdAt),
    // Retries due, and claims a crash left behind.
    index("course_emails_due_idx")
      .on(t.status, t.nextAt)
      .where(sql`${t.status} in ('retry', 'claimed')`),
  ],
);

// A certificate of completion (part B2): one per enrolment, issued when
// someone who finished every lesson asks for it, on a course with
// certificates on. Its id is its public link (16 random bytes, base64url),
// so a link can't be guessed or walked to another's. What it says is kept as
// it was issued; removing the student (or the course, or the account)
// withdraws it.
export const courseCertificates = pgTable(
  "course_certificates",
  {
    id: text("id").primaryKey(),
    enrolmentId: text("enrolment_id")
      .notNull()
      .references(() => courseEnrolments.id, { onDelete: "cascade" }),
    courseId: text("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    // The name on it: their account's when issued, or one they gave.
    name: text("name").notNull(),
    courseTitle: text("course_title").notNull(),
    // The teachers' names when it was issued.
    teachers: jsonb("teachers").$type<string[]>().notNull().default([]),
    lessons: integer("lessons").notNull().default(0),
    minutes: integer("minutes").notNull().default(0),
    // When they first finished the course.
    completedAt: at("completed_at").notNull(),
    issuedAt: at("issued_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("course_certificates_enrolment_idx").on(t.enrolmentId),
    index("course_certificates_course_idx").on(t.courseId, t.issuedAt),
  ],
);

// A person's place in a lesson: where its video was left, and when they
// finished it.
export const courseProgress = pgTable(
  "course_progress",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    lessonId: text("lesson_id")
      .notNull()
      .references(() => courseLessons.id, { onDelete: "cascade" }),
    courseId: text("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    positionSeconds: integer("position_seconds").notNull().default(0),
    // Done; cleared when it's unticked.
    completedAt: at("completed_at"),
    // The first time, which stays: the lesson's completion is counted once.
    firstCompletedAt: at("first_completed_at"),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.lessonId] }),
    index("course_progress_course_idx").on(t.courseId, t.userId),
    index("course_progress_lesson_idx").on(t.lessonId),
  ],
);

// A course's translation into one of the site's other languages (part
// C2): its words by field key (courseTextFields in @repo/contracts), a
// draft until published, beside the published copy and the original's
// words when it was last brought up to date (for "Original changed").
export const courseTranslations = pgTable(
  "course_translations",
  {
    courseId: text("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    language: text("language").notNull(),
    fields: jsonb("fields")
      .$type<Record<string, string>>()
      .notNull()
      .default({}),
    published: jsonb("published").$type<Record<string, string> | null>(),
    source: jsonb("source")
      .$type<Record<string, string>>()
      .notNull()
      .default({}),
    // Saved last by an agent's tool, until a person saves it.
    draftedByAgent: boolean("drafted_by_agent").notNull().default(false),
    updatedBy: text("updated_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
    publishedAt: at("published_at"),
  },
  (t) => [primaryKey({ columns: [t.courseId, t.language] })],
);

// The lesson player's and course pages' fixed words in one of the site's
// languages (part C2), for every course. Saved is live.
export const courseWords = pgTable("course_words", {
  language: text("language").primaryKey(),
  words: jsonb("words").$type<Record<string, string>>().notNull().default({}),
  updatedBy: text("updated_by").references(() => user.id, {
    onDelete: "set null",
  }),
  updatedAt: at("updated_at").defaultNow().notNull(),
});

// An import from Kajabi or Teachable (part C2): a course file, applied in
// one transaction, or a student file, whose rows are worked through in the
// background past the first few hundred. A row's data (a name and an
// address) is cleared once it's done; its outcome and reason stay for the
// report.
export const courseImports = pgTable(
  "course_imports",
  {
    id: text("id").primaryKey(),
    // course or students.
    kind: text("kind").notNull(),
    // kajabi or teachable.
    platform: text("platform").notNull(),
    courseId: text("course_id").references(() => courses.id, {
      onDelete: "set null",
    }),
    // queued, running, done or failed.
    status: text("status").notNull().default("queued"),
    // Whether each student is emailed an invitation (the owner's choice).
    invite: boolean("invite").notNull().default(false),
    total: integer("total").notNull().default(0),
    counts: jsonb("counts")
      .$type<Record<string, number>>()
      .notNull()
      .default({}),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    // A worker's hold on it, so two don't work the same rows at once.
    lockedAt: at("locked_at"),
    finishedAt: at("finished_at"),
  },
  (t) => [
    index("course_imports_created_idx").on(t.createdAt),
    index("course_imports_status_idx").on(t.status, t.createdAt),
  ],
);

export const courseImportRows = pgTable(
  "course_import_rows",
  {
    importId: text("import_id")
      .notNull()
      .references(() => courseImports.id, { onDelete: "cascade" }),
    line: integer("line").notNull(),
    // The row as read, until it's done.
    data: jsonb("data"),
    // queued, created, unchanged, skipped or failed.
    status: text("status").notNull().default("queued"),
    // Why it was skipped or failed, in words for the owner.
    reason: text("reason"),
  },
  (t) => [
    primaryKey({ columns: [t.importId, t.line] }),
    index("course_import_rows_status_idx").on(t.importId, t.status),
  ],
);
