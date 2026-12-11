/*
 * Courses in the sitemap, llms files, the site's own search and the
 * addresses redirects never shadow (PRD 99, part A): /courses while the
 * Course list page is published, and each published course while the
 * design it's drawn with is (PRD 156, part C2: its own, else the
 * default, else the Course page). Lessons are pages, listed with the pages
 * (a locked one is noindex). A course address a page made there before
 * courses shows instead is left out: the page is listed.
 */
import { coursePath, coursesPath } from "@repo/contracts";
import type { SeoEntry, SeoSource } from "../seo/files.js";
import type { Courses } from "./service.js";

export function courseSources(
  courses: Pick<Courses, "catalogue">,
): SeoSource[] {
  return [
    {
      name: "courses",
      async entries(): Promise<SeoEntry[]> {
        const {
          courses: shown,
          listFlags,
          paged,
          hidden,
        } = await courses.catalogue();
        const newest = shown.reduce(
          (latest, course) =>
            course.updatedAt > latest ? course.updatedAt : latest,
          new Date(0).toISOString(),
        );
        const entries: SeoEntry[] = [
          ...(listFlags
            ? [
                {
                  path: coursesPath,
                  title: "Courses",
                  description: "Every course on the site.",
                  lastmod: newest,
                  hub: true,
                  ...listFlags,
                },
              ]
            : []),
          ...shown.flatMap((course) => {
            const flags = paged.get(course.id);
            if (!flags) return [];
            return [
              {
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
                ...flags,
              },
            ];
          }),
        ];
        return entries.filter((entry) => !hidden.has(entry.path));
      },
    },
  ];
}
