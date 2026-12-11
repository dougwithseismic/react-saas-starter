/*
 * Course designs (PRD 156, part C2): the general designs
 * (`../pages/designs.ts`) for courses. The Course page (`courses/course`)
 * is the first; the default is `design_defaults.course`. Every course has
 * a page, a draft one for admins only. The course list at /courses is its
 * own page and has no designs.
 */
import type { CourseDesignList, CourseDesignUser } from "@repo/contracts";
import { asc, type Database, schema } from "@repo/db";
import { createDesigns, type TitleOf } from "../pages/designs.js";

const { courses } = schema;

type CourseUserRow = {
  id: string;
  title: string;
  status: string;
  designId: string | null;
};

export function createCourseDesigns(db: Database) {
  const designs = createDesigns<CourseUserRow, CourseDesignUser>(db, {
    id: "course",
    key: "courses",
    items: courses,
    item: { id: courses.id, slug: courses.slug, designId: courses.designId },
    users: {
      id: courses.id,
      title: courses.title,
      status: courses.status,
      designId: courses.designId,
    },
    // As Admin → Courses lists them.
    order: [asc(courses.title), asc(courses.id)],
    lockOrder: [courses.id],
    userOf: (row, title) => ({
      id: row.id,
      title,
      status: row.status === "published" ? "published" : "draft",
    }),
    says: {
      firstStays:
        "The Course page can't be deleted: courses show it when no other design is live.",
      nothingToCopy:
        "Your site has no Course page to start from. Add the course pages in Admin → Courses first.",
      itemGone: "That course doesn't exist any more.",
    },
  });
  return {
    ...designs,
    list: designs.list as (options?: {
      titleOf?: TitleOf<CourseUserRow>;
    }) => Promise<CourseDesignList>,
  };
}

export type CourseDesigns = ReturnType<typeof createCourseDesigns>;
