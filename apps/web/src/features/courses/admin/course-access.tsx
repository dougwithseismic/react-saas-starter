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
import {
  type AdminCourse,
  type CourseAccess,
  courseAccessSentence,
  coursePlans,
  type Feature,
  featureIds,
  featureName,
  paidPlanIds,
  plans,
  unlockLevels,
} from "@repo/contracts";
import {
  Alert,
  CheckboxField,
  Field,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsCard,
  toast,
} from "@repo/ui";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { GroupField } from "../../store/admin/shared";
import { adminCourses } from "../queries";
import { failed, keep, SaveBar } from "./course-shared";

// --- Access ----------------------------------------------------------------

const noFeature = "none";
const noLevel = "none";

export function AccessTab({
  course,
  readOnly,
}: {
  course: AdminCourse;
  readOnly: boolean;
}) {
  const [access, setAccess] = useState<CourseAccess>(course.access);
  const dirty = JSON.stringify(access) !== JSON.stringify(course.access);
  const save = useMutation({
    mutationFn: () =>
      adminCourses.update(course.id, {
        access,
        baseUpdatedAt: course.updatedAt,
      }),
    onSuccess: (next) => {
      keep(next);
      toast.success(
        "Saved. Lessons open by the new rules within a few seconds.",
      );
    },
    onError: (error) => toast.error(failed(error)),
  });
  const set = (next: Partial<CourseAccess>) =>
    setAccess((current) => ({ ...current, ...next }));
  const opens = coursePlans(access);
  const previews = course.modules.reduce(
    (sum, module) =>
      sum + module.lessons.filter((lesson) => lesson.preview).length,
    0,
  );
  return (
    <form
      noValidate
      className="grid gap-7.5"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <fieldset disabled={readOnly} className="contents">
        <legend className="sr-only">Access</legend>
        <SettingsCard
          title="Who can take it"
          description="Checked on the server for every lesson: locked lessons never reach the page, search or assistants."
        >
          <CheckboxField
            label="Free with an account"
            description="Anyone who signs up can enrol."
            checked={access.free}
            disabled={readOnly}
            onCheckedChange={(on) => set({ free: on === true })}
          />
          <CheckboxField
            label="Free when they join your email list"
            description="They confirm their address (double opt-in), then the course opens."
            checked={access.email}
            disabled={readOnly || access.free}
            onCheckedChange={(on) => set({ email: on === true })}
          />
          <GroupField
            label="Included with these plans"
            hint="Members on any of them get the course, and keep their progress if they leave and come back."
          >
            {paidPlanIds.map((plan) => (
              <CheckboxField
                key={plan}
                label={plans[plan].name}
                description={plans[plan].price}
                checked={access.plans.includes(plan)}
                disabled={readOnly || access.free}
                onCheckedChange={(on) =>
                  set({
                    plans: on
                      ? [...access.plans, plan]
                      : access.plans.filter((one) => one !== plan),
                  })
                }
              />
            ))}
          </GroupField>
          <Field label="Or any plan with this feature" optional>
            <Select
              value={access.feature ?? noFeature}
              disabled={readOnly || access.free}
              onValueChange={(value) =>
                set({
                  feature: value === noFeature ? null : (value as Feature),
                })
              }
            >
              <SelectTrigger
                aria-label="Feature that opens the course"
                className="max-w-80"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={noFeature}>No feature</SelectItem>
                {featureIds.map((feature) => (
                  <SelectItem key={feature} value={feature}>
                    {featureName(feature)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field
            label="Or community members at this level"
            hint="Members reach a level by earning points in the community."
            optional
          >
            <Select
              value={access.level === null ? noLevel : String(access.level)}
              disabled={readOnly || access.free}
              onValueChange={(value) =>
                set({ level: value === noLevel ? null : Number(value) })
              }
            >
              <SelectTrigger
                aria-label="Community level that opens the course"
                className="max-w-80"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={noLevel}>No level</SelectItem>
                {unlockLevels.map((level) => (
                  <SelectItem key={level} value={String(level)}>
                    Level {level} and above
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </SettingsCard>
        <Alert tone="info" title={courseAccessSentence(access)}>
          {access.free
            ? "Signing up is all it takes."
            : opens.length
              ? `Plans that include it: ${opens.map((plan) => plans[plan].name).join(", ")}.`
              : access.email
                ? "Only the email list opens it."
                : access.level !== null
                  ? "Members open it by reaching the level."
                  : "With nothing checked, only people you enrol can take it."}{" "}
          {previews
            ? `${previews} free preview ${previews === 1 ? "lesson opens" : "lessons open"} to anyone.`
            : "Mark a lesson as a free preview in the outline to let anyone try it."}
        </Alert>
      </fieldset>
      {!readOnly && (
        <SaveBar
          dirty={dirty}
          busy={save.isPending}
          onDiscard={() => setAccess(course.access)}
        />
      )}
    </form>
  );
}
