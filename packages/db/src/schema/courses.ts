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
import { pages } from "./pages.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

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
  },
  (t) => [index("courses_status_idx").on(t.status, t.updatedAt)],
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
  },
  (t) => [
    index("course_modules_course_idx").on(t.courseId, t.position),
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
  },
  (t) => [
    index("course_lessons_module_idx").on(t.moduleId, t.position),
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
  },
  (t) => [
    uniqueIndex("course_enrolments_member_idx").on(t.courseId, t.userId),
    index("course_enrolments_user_idx").on(t.userId),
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
