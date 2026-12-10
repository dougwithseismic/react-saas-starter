// The courses' two system pages (PRD 99, part A): how every course's page
// looks, and the list at /courses, designed once in the editor. Neither has
// an address of its own: the course page shows at /courses/<slug>. The
// course page is made of layers bound to the course's fields and its
// pieces (PRD 156, part C1).
import { coursePageSlugs, coursesPath } from "../../courses.js";
import { inlineMarkdownFormat } from "../../inline-markdown.js";
import type { BlockSpec, TemplatePage } from "../build.js";
import {
  button,
  grid,
  image,
  kicker,
  merge,
  padY,
  section,
  stack,
  sx,
  text,
  wrap,
} from "../presets/kit.js";

const ink = "var(--ink)";
const muted = "var(--muted)";

/** The course's own blocks, with the words the template gives them. */
const block = (
  name: BlockSpec["block"],
  layer: string,
  props: Record<string, unknown> = {},
): BlockSpec => ({ block: name, name: layer, props });

/** Home / Courses / the course, its links as inline Markdown. */
const crumbs = (): BlockSpec => ({
  block: "Text",
  name: "Breadcrumb",
  props: {
    text: `[Home](/) / [Courses](${coursesPath}) / {course.title}`,
    format: inlineMarkdownFormat,
    tag: "p",
    preset: "sm",
    style: sx({ color: muted }),
  },
});

/**
 * The template's Course page: the name, what it is and who teaches it
 * beside the price and the Enrol box, kept in view on wide screens; then
 * what you'll learn, the lessons, what's included, the teacher, reviews,
 * questions and a last word that jumps back to the Enrol box.
 */
export function coursePageSections(): BlockSpec[] {
  return [
    section(
      {
        name: "Course",
        style: merge(
          sx({ ...wrap, background: "#ffffff", gap: 40 }),
          sx({ paddingTop: 48, paddingBottom: "var(--section-gap)" }),
        ),
      },
      [
        crumbs(),
        grid(
          {
            name: "Columns",
            style: sx(
              {
                gridTemplateColumns: "minmax(0, 7fr) minmax(0, 5fr)",
                gap: 64,
                alignItems: "start",
                alignSelf: "stretch",
              },
              { gap: 40 },
              { gridTemplateColumns: "minmax(0, 1fr)", gap: 32 },
            ),
          },
          [
            stack({ name: "About", style: sx({ gap: 24, minWidth: 0 }) }, [
              stack({ name: "Head", style: sx({ gap: 12 }) }, [
                kicker("Course"),
                text("{course.title}", {
                  name: "Name",
                  tag: "h1",
                  preset: "h2",
                  style: sx({ color: ink }),
                }),
                text("{course.summary}", {
                  name: "Summary",
                  tag: "p",
                  preset: "lg",
                  style: sx({ color: muted }),
                }),
                text("{course.facts}", {
                  name: "Facts",
                  tag: "p",
                  preset: "sm",
                  style: sx({ color: muted }),
                }),
                text("With {course.teachers}", {
                  name: "Teachers",
                  tag: "p",
                  preset: "sm",
                  style: sx({ color: ink }),
                }),
              ]),
              image(
                { src: "{course.cover}", alt: "{course.coverAlt}" },
                {
                  name: "Cover",
                  eager: true,
                  style: sx({
                    aspectRatio: "16 / 9",
                    borderRadius: 16,
                    alignSelf: "stretch",
                    background: "var(--paper)",
                  }),
                },
              ),
            ]),
            stack(
              {
                name: "Enrol",
                style: sx(
                  {
                    gap: 20,
                    minWidth: 0,
                    padding: 28,
                    border: "1px solid var(--stroke)",
                    borderRadius: 16,
                    position: "sticky",
                    top: "calc(var(--nav-space, 96px) + 16px)",
                  },
                  undefined,
                  { position: "static", padding: 20 },
                ),
              },
              [
                block("CoursePrice", "Price", { size: "medium" }),
                block("CourseEnrol", "Enrol box", { certificate: true }),
              ],
            ),
          ],
        ),
      ],
    ),
    {
      block: "CourseOutcomes",
      name: "What you'll learn",
      props: { heading: "What you'll be able to do" },
    },
    block("CourseLessons", "Lessons", {
      heading: "Syllabus",
      open: "first",
      showFacts: true,
    }),
    {
      block: "CourseIncluded",
      name: "What's included",
      props: { heading: "What's included" },
    },
    block("CourseInstructor", "Instructor", {
      heading: "Your teacher",
      showBio: true,
    }),
    // The course's verified reviews (PRD 129): nothing shows until a
    // student who finished it has written one.
    {
      block: "Reviews",
      name: "Reviews",
      props: {
        of: "current",
        heading: "What students say",
        limit: 6,
        layout: "grid",
        showSummary: true,
        allowWriting: true,
      },
    },
    {
      block: "CourseFaq",
      name: "Questions",
      props: { heading: "Questions" },
    },
    // The last word: back up to the Enrol box. With no lessons yet, its
    // facts and button are left out and the heading stays.
    section(
      {
        name: "Final call to action",
        style: merge(
          sx({
            ...wrap,
            alignItems: "center",
            gap: 16,
            background: "var(--linen)",
            textAlign: "center",
          }),
          padY,
        ),
      },
      [
        text("Ready to start?", {
          name: "Heading",
          tag: "h2",
          preset: "h3",
          style: sx({ color: ink }),
        }),
        text("{course.facts}", {
          name: "Facts",
          tag: "p",
          preset: "sm",
          style: sx({ color: muted }),
        }),
        button(
          { label: "Get started", href: "{course.enrol}" },
          { name: "Get started" },
        ),
      ],
    ),
  ];
}

export const coursePage: TemplatePage = {
  slug: coursePageSlugs.course,
  title: "Course",
  description:
    "How every course's page looks: its name, price and Enrol box, what you'll learn, the lessons, the teacher and the questions people ask, each filled in from the course.",
  // Bound layers and the course's pieces (PRD 156, part C1), in place of
  // the hero and the offer, which stay for pages that use them.
  sections: coursePageSections(),
};

export const courseListPage: TemplatePage = {
  slug: coursePageSlugs.list,
  title: "Courses",
  description: "The course list at /courses: every published course.",
  sections: [
    {
      block: "CourseList",
      name: "Courses",
      props: {
        kicker: "Courses",
        heading: "Learn it properly",
        intro:
          "Short, practical courses. Every lesson ends with something to try.",
        columns: 3,
      },
    },
  ],
};
