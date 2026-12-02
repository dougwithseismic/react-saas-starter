import {
  analyticsWindowSchema,
  courseImportKindSchema,
  courseImportPlatformSchema,
  siteLanguageCodeSchema,
} from "@repo/contracts";
import { z } from "zod";

/** A course's tabs in Admin → Courses; Outline is the default and has no ?tab=. */
export const courseTabs = [
  "outline",
  "details",
  "access",
  "students",
  "analytics",
  "translations",
] as const;
export type CourseTab = (typeof courseTabs)[number];

export const adminCourseSearch = z.object({
  tab: z.enum(courseTabs).optional().catch(undefined),
  // Students (PRD 99, part B1): a search and a cohort ("none" for people in
  // none), so a filtered list has its own address.
  q: z.string().max(200).optional().catch(undefined),
  cohort: z.string().max(200).optional().catch(undefined),
  // Analytics (part B2): the funnel's window, 7, 30 or 90 days; left out
  // for all time.
  days: analyticsWindowSchema.optional(),
  // Translations (part C2): the language being edited.
  language: siteLanguageCodeSchema.optional().catch(undefined),
});

/** Admin → Courses → Import (part C2): where from, and what. */
export const courseImportSearch = z.object({
  platform: courseImportPlatformSchema.optional().catch(undefined),
  kind: courseImportKindSchema.optional().catch(undefined),
});
