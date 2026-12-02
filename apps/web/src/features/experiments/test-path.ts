/*
 * Where a tested page shows. Most pages have their own address; the course
 * page (PRD 99, part B2) has none: it's how every course's page looks, at
 * /courses/<course>, so a test on it runs on all of them. A published
 * course's address stands in for it in links and baselines, or the course
 * list while there's none.
 */
import {
  coursePageSlugs,
  coursePath,
  coursesPath,
  pagePath,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { adminCoursesOptions } from "../courses/queries";

export function testPath(slug: string, course?: string | null) {
  if (slug !== coursePageSlugs.course) return pagePath(slug);
  return course ? coursePath(course) : coursesPath;
}

/** What a picker calls a page: the course page says it's every course's. */
export function testPageLabel(
  page: { slug: string; title: string },
  course?: string | null,
) {
  return page.slug === coursePageSlugs.course
    ? `${page.title} (every course${course ? `, e.g. ${coursePath(course)}` : ""})`
    : `${page.title} (${pagePath(page.slug)})`;
}

/**
 * `testPath` with a published course to stand in for the course page,
 * asked for only when one of these pages is it.
 */
export function useTestPath(slugs: readonly (string | null | undefined)[]) {
  const needed = slugs.includes(coursePageSlugs.course);
  const courses = useQuery({ ...adminCoursesOptions, enabled: needed });
  const course =
    courses.data?.courses.find((one) => one.status === "published")?.slug ??
    null;
  return {
    course,
    path: (slug: string) => testPath(slug, course),
  };
}
