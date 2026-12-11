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
import { type AdminCourse, coursePath } from "@repo/contracts";
import {
  Alert,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Badge,
  Button,
  Tabs,
  TabsList,
  TabsTrigger,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Link,
  useNavigate,
  useParams,
  useSearch,
} from "@tanstack/react-router";
import { ArrowLeft, ExternalLink, Trash2 } from "lucide-react";
import { useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { queryClient } from "../../../lib/query-client";
import { ShareButton } from "../../links/share";
import { useReadOnly } from "../../store/admin/shared";
import { adminCourseOptions, adminCourses } from "../queries";
import type { CourseTab } from "../search";
import { CourseAnalyticsTab } from "./analytics";
import { AccessTab } from "./course-access";
import { Details } from "./course-details";
import { Outline } from "./course-outline";
import { failed, keep } from "./course-shared";
import { CourseStatusBadge, refreshCourses } from "./list";
import { CourseSaleCard } from "./sale";
import { StudentsTab } from "./students";
import { TranslationsTab } from "./translations";

export default function AdminCoursePage() {
  const { courseId } = useParams({ from: "/admin/courses/$courseId" });
  const course = useQuery(adminCourseOptions(courseId));
  if (course.isError)
    return (
      <div className="p-5">
        <QueryError error={course.error} retry={() => course.refetch()} />
      </div>
    );
  if (!course.data)
    return (
      <div className="p-5">
        <Loading />
      </div>
    );
  return <CourseScreen course={course.data} />;
}

function CourseScreen({ course }: { course: AdminCourse }) {
  const search = useSearch({ from: "/admin/courses/$courseId" });
  const navigate = useNavigate({ from: "/admin/courses/$courseId" });
  const readOnly = useReadOnly();
  const tab: CourseTab = search.tab ?? "outline";
  const [deleting, setDeleting] = useState(false);
  const publish = useMutation({
    mutationFn: (status: AdminCourse["status"]) =>
      adminCourses.update(course.id, { status }),
    onSuccess: (saved) => {
      keep(saved);
      toast.success(
        saved.status === "published"
          ? "Published. Its page and published lessons are live."
          : "Unpublished. Only admins can see it now.",
      );
    },
    onError: (error) => toast.error(failed(error)),
  });
  const removing = useMutation({
    mutationFn: () => adminCourses.remove(course.id),
    onSuccess: (removed) => {
      queryClient.removeQueries({
        queryKey: adminCourseOptions(course.id).queryKey,
      });
      void refreshCourses();
      toast.success(
        `Deleted ${removed.title}${removed.lessons ? ` and its ${removed.lessons} lesson ${removed.lessons === 1 ? "page" : "pages"}` : ""}`,
      );
      void navigate({ to: "/admin/courses" });
    },
    onError: (error) => toast.error(failed(error)),
  });
  const lessons = course.modules.reduce(
    (sum, module) => sum + module.lessons.length,
    0,
  );
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-12.75 shrink-0 items-center gap-2 border-border border-b px-2.5">
        <Button asChild variant="ghost" size="icon" aria-label="All courses">
          <Link to="/admin/courses">
            <ArrowLeft />
          </Link>
        </Button>
        <h1 className="truncate font-[550] text-[12px] text-foreground">
          {course.title}
        </h1>
        <CourseStatusBadge status={course.status} />
        {course.sample && <Badge variant="outline">Sample</Badge>}
        <span className="flex-1" />
        <Button asChild variant="ghost" size="sm">
          <a href={coursePath(course.slug)} target="_blank" rel="noreferrer">
            <ExternalLink />
            <span className="max-sm:hidden">
              {course.status === "published" ? "View" : "Preview"}
            </span>
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        </Button>
        <ShareButton kind="course" id={course.id} title={course.title} />
        {!readOnly && (
          <>
            <Button
              size="sm"
              variant={course.status === "published" ? "secondary" : "primary"}
              loading={publish.isPending}
              onClick={() =>
                publish.mutate(
                  course.status === "published" ? "draft" : "published",
                )
              }
            >
              {course.status === "published" ? "Unpublish" : "Publish"}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={
                course.sample ? "Remove the sample course" : "Delete course"
              }
              onClick={() => setDeleting(true)}
            >
              <Trash2 />
            </Button>
          </>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid w-full max-w-215 gap-6 px-5 pt-6 pb-10">
          {course.sample && (
            <Alert
              tone="info"
              title="This is the template's sample course"
              action={
                !readOnly && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setDeleting(true)}
                  >
                    Remove it
                  </Button>
                )
              }
            >
              Use it to see how a course works, or edit it into your own.
              Removing it deletes its lesson pages, and it won't come back.
            </Alert>
          )}
          <Tabs
            value={tab}
            onValueChange={(value) =>
              void navigate({
                search: (prev) => ({
                  ...prev,
                  tab: value === "outline" ? undefined : (value as CourseTab),
                }),
                replace: true,
              })
            }
          >
            <TabsList aria-label="Course" className="overflow-x-auto">
              <TabsTrigger value="outline">Outline</TabsTrigger>
              <TabsTrigger value="details">Details</TabsTrigger>
              <TabsTrigger value="access">Access</TabsTrigger>
              <TabsTrigger value="students">Students</TabsTrigger>
              <TabsTrigger value="analytics">Analytics</TabsTrigger>
              <TabsTrigger value="translations">Translations</TabsTrigger>
            </TabsList>
          </Tabs>
          {tab === "outline" ? (
            <Outline course={course} readOnly={readOnly} />
          ) : tab === "details" ? (
            <Details
              key={course.updatedAt}
              course={course}
              readOnly={readOnly}
            />
          ) : tab === "students" ? (
            <StudentsTab course={course} readOnly={readOnly} />
          ) : tab === "analytics" ? (
            <CourseAnalyticsTab course={course} />
          ) : tab === "translations" ? (
            <TranslationsTab
              course={course}
              language={search.language}
              readOnly={readOnly}
            />
          ) : (
            <div className="grid gap-7.5">
              <AccessTab
                key={course.updatedAt}
                course={course}
                readOnly={readOnly}
              />
              {/* Sold alone in the store (PRD 99, part C1). */}
              <CourseSaleCard
                courseId={course.id}
                published={course.status === "published"}
                readOnly={readOnly}
              />
            </div>
          )}
        </div>
      </div>
      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent>
          <AlertDialogTitle>
            {course.sample
              ? "Remove the sample course?"
              : `Delete ${course.title}?`}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {lessons
              ? `Its ${lessons} lesson ${lessons === 1 ? "page goes" : "pages go"} with it, and so does everyone's progress. This can't be undone.`
              : "This can't be undone."}
          </AlertDialogDescription>
          <div className="flex justify-end gap-2.5">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => removing.mutate()}>
              {course.sample ? "Remove" : "Delete"}
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
