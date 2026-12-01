import { z } from "zod";

/** A course's tabs in Admin → Courses; Outline is the default and has no ?tab=. */
export const courseTabs = ["outline", "details", "access"] as const;
export type CourseTab = (typeof courseTabs)[number];

export const adminCourseSearch = z.object({
  tab: z.enum(courseTabs).optional().catch(undefined),
});
