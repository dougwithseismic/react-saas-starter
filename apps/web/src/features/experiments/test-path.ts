/*
 * Where a tested page shows. Most pages have their own address; the course
 * page (PRD 99, part B2) has none: it's how a course's page looks, at
 * /courses/<course>, so a test on it runs on the courses drawn with it
 * (those on Default while it's the default, PRD 156 part C2). A published
 * one's address stands in for it in links and baselines, or the course
 * list while there's none.
 */
import {
  coursePageSlugs,
  coursePath,
  coursesPath,
  pagePath,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { adminCoursesOptions, courseDesigns } from "../courses/queries";

export function testPath(slug: string, course?: string | null) {
  if (slug !== coursePageSlugs.course) return pagePath(slug);
  return course ? coursePath(course) : coursesPath;
}

/** What a picker calls a page: the course page says whose it is. */
export function testPageLabel(
  page: { slug: string; title: string },
  course?: string | null,
) {
  return page.slug === coursePageSlugs.course
    ? `${page.title} (courses drawn with it${course ? `, e.g. ${coursePath(course)}` : ""})`
    : `${page.title} (${pagePath(page.slug)})`;
}

/**
 * `testPath` with a published course drawn with the course page to stand
 * in for it, asked for only when one of these pages is it.
 */
export function useTestPath(slugs: readonly (string | null | undefined)[]) {
  const needed = slugs.includes(coursePageSlugs.course);
  const courses = useQuery({ ...adminCoursesOptions, enabled: needed });
  const designs = useQuery({ ...courseDesigns.options, enabled: needed });
  // As the site draws them: a course's own design while it's published,
  // else the default.
  const list = designs.data?.designs ?? [];
  const live = new Set(
    list.filter((design) => design.published).map((design) => design.id),
  );
  const drawsDefault =
    list.find((design) => design.isDefault)?.slug === coursePageSlugs.course;
  const course =
    (drawsDefault &&
      courses.data?.courses.find(
        (one) =>
          one.status === "published" &&
          !(one.designId && live.has(one.designId)),
      )?.slug) ||
    null;
  return {
    course,
    path: (slug: string) => testPath(slug, course),
  };
}
