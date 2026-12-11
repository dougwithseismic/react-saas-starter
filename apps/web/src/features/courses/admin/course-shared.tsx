/*
 * A course in Admin → Courses (PRD 99, part A), in tabs, each at its
 * own address (?tab=):
 *
 * - Outline: modules and their lessons as a tree. Drag a lesson (or use
 *   its menu) to reorder, rename and set free previews inline, and add a
 *   lesson, which makes its page and opens it in the editor.
 * - Details: title, address, summary, cover, teacher, outcomes, FAQ, the
 *   completion screen's certificate and next step, and search.
 * - Access: free, free with email, plans or a feature; and selling it
 *   alone in the store at a price (PRD 99, part C1).
 * - Students (part B1): who's enrolled, their cohort and progress, and
 *   the course's cohorts.
 * - Analytics (part B2): the completion funnel, the lesson most people
 *   stop at, certificates given and what the course brought in.
 *
 * Part B1 adds, in the outline's menus, when a module or lesson opens and
 * how a lesson is completed (its tick, or passing a quiz).
 *
 * Every write goes to the server, which checks the role and audits it.
 */
import type { AdminCourse } from "@repo/contracts";
import { Button } from "@repo/ui";
import { ApiError } from "../../../lib/auth-client";
import { queryClient } from "../../../lib/query-client";
import { adminCourseOptions } from "../queries";
import { refreshCourses } from "./list";

/** The course as the server now has it, everywhere it's shown. */
export function keep(course: AdminCourse) {
  queryClient.setQueryData(adminCourseOptions(course.id).queryKey, course);
  void refreshCourses();
}

export const failed = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : "That didn't save. Check your connection and try again.";

export function SaveBar({
  dirty,
  busy,
  onDiscard,
}: {
  dirty: boolean;
  busy: boolean;
  onDiscard: () => void;
}) {
  return (
    <div className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-(--fr-card-border) bg-card px-3.25 py-2.5 shadow-card">
      <span className="text-muted-foreground" aria-live="polite">
        {dirty ? "You have unsaved changes." : "All changes saved."}
      </span>
      <span className="flex gap-2">
        {dirty && (
          <Button type="button" variant="ghost" onClick={onDiscard}>
            Discard
          </Button>
        )}
        <Button type="submit" loading={busy} disabled={!dirty}>
          Save
        </Button>
      </span>
    </div>
  );
}
