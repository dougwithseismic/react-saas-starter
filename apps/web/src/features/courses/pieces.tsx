/*
 * A course's page in pieces (PRD 156, part C1), so it can be designed like
 * any page, as a product's is (part A1). Each shows the page's course (the
 * Course page's, or the one the editor previews), drawn as the course
 * blocks draw it; anywhere else the editor shows the sample course, with
 * a note, and visitors see nothing.
 *
 * - Lessons: the published outline, the learner's own progress and the
 *   free previews open, as Course syllabus has them.
 * - Enrol box: the ways in (Buy, Enrol, Join, Continue) through the same
 *   offer as the hero's. It answers `{course.enrol}` and `{course.buy}`.
 * - Price: what checkout charges for it alone, its "was" and instalments,
 *   or Free.
 * - Instructor: its teachers, linked to their pages.
 *
 * Only what the course's page shows visitors: no lesson's content.
 */

import type { UserComponent } from "@craftjs/core";
import {
  courseEnrolAnchor,
  courseFacts,
  courseFieldValue,
  hiddenNote,
  type PageCourse,
} from "@repo/contracts";
import type { ReactNode } from "react";
import { EText, useEditing, useSite } from "../site/kit/editable";
import { usePageData } from "../site/kit/page-data";
import { PiecePlaced } from "../site/kit/piece-placed";
import { defineBlock } from "../site/kit/ui";
import { CourseOutline, DraftNote, TeacherCard } from "./blocks";
import { CourseOfferBox } from "./offer";
import { editorSampleCourse, isEditorSample } from "./sample";
import { useCourseWords } from "./words";
import "./courses.css";

/** The course a piece shows, and what the editor says about it. */
type PieceCourse = {
  item: PageCourse | null;
  /** The page's own course (or the one previewed): its anchors are the page's. */
  own: boolean;
  sample: boolean;
  note: ReactNode;
};

const sampleItem: PageCourse = { course: editorSampleCourse };

/** The page's course, else in the editor the sample. */
function usePieceCourse(): PieceCourse {
  const editing = useEditing();
  const own = usePageData()?.course ?? null;
  if (own)
    return {
      item: own,
      own: true,
      sample: isEditorSample(own.course),
      note: null,
    };
  if (!editing) return { item: null, own: false, sample: false, note: null };
  return {
    item: sampleItem,
    own: false,
    sample: true,
    note: (
      <p className="co-note" role="note" contentEditable={false}>
        This shows the sample course. Put it on the Course page to show each
        course there.
      </p>
    ),
  };
}

/**
 * A course piece: drawn by `children`, or nothing on the site when there's
 * no course or `hides` gives a reason ("has no published lessons"). The
 * editor shows the reason, faded, in its place.
 */
function CoursePiece({
  hides,
  narrow,
  id,
  children,
}: {
  hides?: (item: PageCourse) => string | null;
  narrow?: boolean;
  /** An anchor for the page's links (`#enrol`), on the page's own course. */
  id?: string;
  children: (item: PageCourse, found: PieceCourse) => ReactNode;
}) {
  const editing = useEditing();
  const found = usePieceCourse();
  const { item, note, own } = found;
  const placed = { narrow, id: own ? id : undefined, className: "co-piece" };
  if (!item)
    return editing && note ? <PiecePlaced {...placed} note={note} /> : null;
  const reason = hides?.(item) ?? null;
  if (reason && !editing) return null;
  const hidden = reason ? hiddenNote([reason], "course") : undefined;
  return (
    <PiecePlaced {...placed} note={note} hidden={hidden}>
      {hidden ? (
        <p className="t-sm co-muted">{hidden}</p>
      ) : (
        children(item, found)
      )}
    </PiecePlaced>
  );
}

/** A piece's own heading, typed on the canvas: none on the site when cleared. */
function PieceHeading({ text }: { text: string | undefined }) {
  const editing = useEditing();
  if (!editing && !text?.trim()) return null;
  return (
    <EText
      path="heading"
      as="h2"
      className="t-h3 co-piece-heading"
      placeholder="Add a heading"
    />
  );
}

const noLessons = ({ course }: PageCourse) =>
  course.totals.lessons ? null : "has no published lessons";

/* Lessons ------------------------------------------------------------------ */

export type CourseLessonsProps = {
  heading?: string;
  open?: "first" | "all" | "none";
  showFacts?: boolean;
};

function CourseLessonsView({
  heading,
  open = "first",
  showFacts = true,
}: CourseLessonsProps) {
  const words = useCourseWords();
  const editing = useEditing();
  return (
    <CoursePiece hides={noLessons}>
      {({ course }, { sample }) => (
        <>
          <PieceHeading text={heading} />
          {showFacts && (
            <p className="t-sm co-muted">
              {courseFacts(course, words).join(" · ")}
            </p>
          )}
          <CourseOutline
            course={course}
            live={!sample && !editing}
            editing={editing}
            open={open}
          />
        </>
      )}
    </CoursePiece>
  );
}

export const CourseLessons = defineBlock(CourseLessonsView, {
  label: "Lessons",
  fields: [
    { type: "text", key: "heading", label: "Heading" },
    {
      type: "choice",
      key: "open",
      label: "Modules open",
      options: [
        ["first", "First"],
        ["all", "All"],
        ["none", "None"],
      ],
    },
    { type: "toggle", key: "showFacts", label: "Counts", fallback: true },
  ],
});

/* Enrol box ---------------------------------------------------------------- */

export type CourseEnrolProps = { certificate?: boolean };

function CourseEnrolView({ certificate = true }: CourseEnrolProps) {
  const editing = useEditing();
  // An admin on a draft's page: say only admins see it, as the hero does.
  const draft = !!useSite().course?.preview && !editing;
  return (
    <CoursePiece narrow id={courseEnrolAnchor}>
      {({ course }, { sample, own }) => (
        <>
          {draft && own && <DraftNote />}
          <CourseOfferBox
            course={course}
            sample={sample || editing}
            certificate={certificate}
          />
        </>
      )}
    </CoursePiece>
  );
}

export const CourseEnrol = defineBlock(CourseEnrolView, {
  label: "Enrol box",
  fields: [
    {
      type: "toggle",
      key: "certificate",
      label: "Certificate, when finished",
      fallback: true,
    },
  ],
});

/* Price -------------------------------------------------------------------- */

export type CoursePriceProps = { size?: "large" | "medium" };

function CoursePriceView({ size = "large" }: CoursePriceProps) {
  return (
    <CoursePiece
      hides={(item) =>
        courseFieldValue(item, "price") ? null : "isn't sold on its own"
      }
    >
      {(item) => {
        const was = courseFieldValue(item, "compareAt");
        const plan = courseFieldValue(item, "instalments");
        return (
          <div className="co-piece-price">
            <p className={size === "large" ? "t-h3" : "t-lg"}>
              <span data-sale={was ? "" : undefined}>
                {was && <span className="co-sr">Sale price </span>}
                {courseFieldValue(item, "price")}
              </span>
              {was && (
                <s>
                  <span className="co-sr">Was </span>
                  {was}
                </s>
              )}
            </p>
            {plan && <p className="t-sm co-muted">{plan}</p>}
          </div>
        );
      }}
    </CoursePiece>
  );
}

export const CoursePrice = defineBlock(CoursePriceView, {
  label: "Price",
  fields: [
    {
      type: "choice",
      key: "size",
      label: "Size",
      options: [
        ["large", "Large"],
        ["medium", "Medium"],
      ],
    },
  ],
});

/* Instructor --------------------------------------------------------------- */

export type CourseInstructorProps = { heading?: string; showBio?: boolean };

function CourseInstructorView({
  heading,
  showBio = true,
}: CourseInstructorProps) {
  return (
    <CoursePiece
      hides={({ course }) =>
        course.teachers.length ? null : "names no instructor"
      }
    >
      {({ course }) => (
        <>
          <PieceHeading text={heading} />
          <div className="co-teachers">
            {course.teachers.map((teacher) => (
              <TeacherCard key={teacher.slug} teacher={teacher} bio={showBio} />
            ))}
          </div>
        </>
      )}
    </CoursePiece>
  );
}

export const CourseInstructor = defineBlock(CourseInstructorView, {
  label: "Instructor",
  fields: [
    { type: "text", key: "heading", label: "Heading" },
    { type: "toggle", key: "showBio", label: "Bio", fallback: true },
  ],
});

export const coursePieces = {
  CourseLessons: CourseLessons as UserComponent<never>,
  CourseEnrol: CourseEnrol as UserComponent<never>,
  CoursePrice: CoursePrice as UserComponent<never>,
  CourseInstructor: CourseInstructor as UserComponent<never>,
};
