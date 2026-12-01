/*
 * Courses in the sitemap, llms files, the site's own search and the
 * addresses redirects never shadow (PRD 99, part A): /courses while the
 * Course list page is published, and each published course while the
 * Course page is. Lessons are pages, listed with the pages (a locked one
 * is noindex). A course address a page made there before courses shows
 * instead is left out: the page is listed.
 */
import { coursePageSlugs, coursePath, coursesPath } from "@repo/contracts";
import type { SeoEntry, SeoSource } from "../seo/files.js";
import type { Courses } from "./service.js";

export function courseSources(
  courses: Pick<Courses, "catalogue">,
): SeoSource[] {
  return [
    {
      name: "courses",
      async entries(): Promise<SeoEntry[]> {
        const { courses: shown, live, hidden } = await courses.catalogue();
        const newest = shown.reduce(
          (latest, course) =>
            course.updatedAt > latest ? course.updatedAt : latest,
          new Date(0).toISOString(),
        );
        const entries: SeoEntry[] = [
          ...(live.has(coursePageSlugs.list)
            ? [
                {
                  path: coursesPath,
                  title: "Courses",
                  description: "Every course on the site.",
                  lastmod: newest,
                  hub: true,
                },
              ]
            : []),
          ...(live.has(coursePageSlugs.course)
            ? shown.map((course) => ({
                path: coursePath(course.slug),
                title: course.seoTitle || course.title,
                description:
                  course.seoDescription || course.summary || course.title,
                lastmod: course.updatedAt,
                text: [
                  course.summary,
                  course.about,
                  course.outcomes.join("\n"),
                  course.modules
                    .flatMap((module) => [
                      module.title,
                      ...module.lessons.map((lesson) => lesson.title),
                    ])
                    .join("\n"),
                ]
                  .filter(Boolean)
                  .join("\n"),
              }))
            : []),
        ];
        return entries.filter((entry) => !hidden.has(entry.path));
      },
    },
  ];
}
