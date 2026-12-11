/*
 * Course designs (PRD 156, part C2): what Admin → Courses → Designs and a
 * course's Page design card need of them, as every source's
 * (../../designs). Each design is drawn with the newest published course
 * (or the sample). Apart from the tab, so the course editor doesn't load
 * it.
 */
import {
  type CourseDesign,
  type CourseDesignUser,
  coursePath,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import type { DesignFill, DesignKind } from "../../designs/queries";
import {
  chooseCourseDesign,
  courseDesigns,
  coursePagePreviewOptions,
  refreshCourseDesigns,
} from "../queries";

/**
 * What a course design is drawn with: this course as its page shows it,
 * else the newest published one (C1's page preview); the sample course
 * when there's none, or for the demo viewer.
 */
function useCourseFill(slug?: string): DesignFill {
  const shown = useQuery(coursePagePreviewOptions(slug)).data?.shown;
  return useMemo(() => ({ course: shown ?? undefined }), [shown]);
}

export const courseDesignKind: DesignKind<CourseDesign, CourseDesignUser> = {
  source: "course",
  api: courseDesigns,
  choose: chooseCourseDesign,
  usersOf: (design) => design.courses,
  detailOf: (course) => (course.status === "published" ? "" : "Draft"),
  useFill: useCourseFill,
  useRefreshItems: () => refreshCourseDesigns,
  previewing: (slug) => ({ course: slug }),
  pathOf: coursePath,
  examples: "Big cover, Long letter",
};
