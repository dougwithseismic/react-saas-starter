/*
 * Previewing the Course page and course designs (PRD 156, parts C1 and
 * C2): which course the page editor draws it with, in a bar over the
 * canvas, as a product's (part A1). Every course is listed, drafts too, with the sample course to
 * design with. Nothing is saved: the choice is the address's `?course=`,
 * so a link opens the page with the same one.
 */
import {
  type CoursePagePreview,
  courseFieldValue,
  coursePageData,
  coursePath,
  designSourceOf,
  type Page,
  type SiteCourse,
} from "@repo/contracts";
import { Tooltip } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { GraduationCap, Pencil } from "lucide-react";
import { useMemo } from "react";
import { coursePagePreviewOptions } from "../courses/queries";
import { editorSampleCourse, editorSampleSite } from "../courses/sample";
import { linkClass, PreviewingBar } from "./previewing-bar";
import { patchEditorSearch } from "./search";

/** `?course=` for the sample course: no address starts with `_`. */
const sampleChoice = "_sample";

function usePreview(page: Page) {
  const on = designSourceOf(page.slug) === "course";
  const chosen = useSearch({
    strict: false,
    select: (search: { course?: string }) => search.course,
  });
  const made = chosen === sampleChoice;
  const preview = useQuery({
    ...coursePagePreviewOptions(made ? undefined : chosen),
    enabled: on && !made,
  });
  return { on, made, preview };
}

/** The chosen course, else the sample (chosen, or with none to show). */
const shownCourse = (made: boolean, data: CoursePagePreview | undefined) =>
  made || !data?.shown ? editorSampleSite : data.shown;

/**
 * What the editor's canvas gets as the Course page's course: the chosen
 * one, else the sample (when chosen, or with no course to show: none yet,
 * the demo viewer); nothing on any other page.
 */
export function useCoursePreview(page: Page): SiteCourse | undefined {
  const { on, made, preview } = usePreview(page);
  const data = preview.data;
  return useMemo(
    () => (on ? shownCourse(made, data) : undefined),
    [on, made, data],
  );
}

type Item = CoursePagePreview["items"][number];

/**
 * The bar over the Course page's canvas: which course fills its fields
 * in, to change it, and links to its page and to edit it.
 */
export function CoursePreviewBar({ page }: { page: Page }) {
  const navigate = useNavigate();
  const { on, made, preview } = usePreview(page);
  if (!on) return null;
  const items = preview.data?.items ?? [];
  const site = shownCourse(made, preview.data);
  const item = coursePageData(site).course ?? { course: editorSampleCourse };
  const { course } = item;
  const real = !made && !!preview.data?.shown;
  const lessons = courseFieldValue(item, "lessons") || "No lessons yet";
  const price = courseFieldValue(item, "price");
  const detail = real
    ? [price, lessons, site.preview ? "Draft" : ""].filter(Boolean).join(" · ")
    : `${lessons} · made up, to design with`;
  const choice = (each: Item) => ({
    value: each.slug,
    title: each.title,
    detail: each.status === "published" ? "Published" : "Draft",
  });
  return (
    <PreviewingBar
      source="course"
      value={real ? course.slug : sampleChoice}
      label={real ? course.title : "Sample course"}
      detail={detail}
      image={course.cover?.src}
      icon={<GraduationCap aria-hidden className="size-4" />}
      tooltip="The course this page is filled in with: blue words on the canvas come from it. Nothing is saved."
      noun="courses"
      groups={[
        {
          choices: [
            {
              value: sampleChoice,
              title: "Sample course",
              detail: "Made up, to design with",
            },
          ],
        },
        {
          heading: "Published",
          choices: items
            .filter((each) => each.status === "published")
            .map(choice),
        },
        {
          heading: "Drafts",
          choices: items
            .filter((each) => each.status !== "published")
            .map(choice),
        },
      ]}
      footer={
        preview.isSuccess && items.length === 0
          ? "No courses yet: add one in Admin → Courses."
          : undefined
      }
      onChoose={(next) => patchEditorSearch(navigate, { course: next })}
      open={
        real
          ? { href: coursePath(course.slug), label: "Open this course's page" }
          : undefined
      }
      edit={
        real ? (
          <Tooltip content="Edit this course" side="bottom">
            <Link
              to="/admin/courses/$courseId"
              params={{ courseId: course.id }}
              target="_blank"
              aria-label="Edit this course"
              className={linkClass}
            >
              <Pencil aria-hidden className="size-3.5" />
            </Link>
          </Tooltip>
        ) : undefined
      }
    />
  );
}
