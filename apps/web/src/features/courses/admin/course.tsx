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
  type AdminLesson,
  type AdminModule,
  type CourseAccess,
  type CourseFaq,
  type CourseInput,
  courseAccessSentence,
  courseInputSchema,
  courseLimits,
  coursePath,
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
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Badge,
  Button,
  CheckboxField,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Field,
  Input,
  PrefixedInput,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsCard,
  Switch,
  Tabs,
  TabsList,
  TabsTrigger,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Link,
  useNavigate,
  useParams,
  useSearch,
} from "@tanstack/react-router";
import {
  ArrowLeft,
  ExternalLink,
  GripVertical,
  MoreHorizontal,
  PenLine,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import {
  type FormEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { ApiError } from "../../../lib/auth-client";
import { queryClient } from "../../../lib/query-client";
import { PageDesignCard } from "../../designs/design-card";
import { ShareButton } from "../../links/share";
import {
  finalSlug,
  GroupField,
  ImageField,
  typedSlug,
  useReadOnly,
} from "../../store/admin/shared";
import {
  adminCourseOptions,
  adminCourses,
  adminCoursesOptions,
} from "../queries";
import type { CourseTab } from "../search";
import { CourseAnalyticsTab } from "./analytics";
import { courseDesignKind } from "./design-kind";
import { CourseStatusBadge, refreshCourses } from "./list";
import { CourseSaleCard } from "./sale";
import { StudentsTab } from "./students";
import {
  CompletionDialog,
  QuizBadge,
  ReleaseBadge,
  ReleaseDialog,
  type TimingCourse,
} from "./timing";
import { TranslationsTab } from "./translations";

/** The course as the server now has it, everywhere it's shown. */
function keep(course: AdminCourse) {
  queryClient.setQueryData(adminCourseOptions(course.id).queryKey, course);
  void refreshCourses();
}

const failed = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : "That didn't save. Check your connection and try again.";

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

// --- Outline ----------------------------------------------------------------

type Place = { moduleId: string; index: number };

/** The outline with one lesson moved to a place (another module, too). */
function moved(modules: AdminModule[], lessonId: string, to: Place) {
  let lesson: AdminLesson | undefined;
  let from: Place | undefined;
  const without = modules.map((module) => {
    const index = module.lessons.findIndex((one) => one.id === lessonId);
    if (index < 0) return module;
    lesson = module.lessons[index];
    from = { moduleId: module.id, index };
    return {
      ...module,
      lessons: module.lessons.filter((one) => one.id !== lessonId),
    };
  });
  if (!lesson || !from) return modules;
  const target = { ...to };
  // Removing it first shifts the places after it in its own module.
  if (from.moduleId === to.moduleId && from.index < to.index) target.index -= 1;
  return without.map((module) =>
    module.id === target.moduleId
      ? {
          ...module,
          lessons: [
            ...module.lessons.slice(0, target.index),
            lesson as AdminLesson,
            ...module.lessons.slice(target.index),
          ],
        }
      : module,
  );
}

const outlineOf = (modules: AdminModule[]) =>
  modules.map((module) => ({
    ...(module.id.startsWith("new:") ? {} : { id: module.id }),
    title: module.title.trim() || "Untitled module",
    // Left out keeps what the server has.
    ...(module.release === undefined ? {} : { release: module.release }),
    lessons: module.lessons.map((lesson) => lesson.id),
  }));

type LessonInput = Parameters<typeof adminCourses.updateLesson>[2];

function Outline({
  course,
  readOnly,
}: {
  course: AdminCourse;
  readOnly: boolean;
}) {
  const navigate = useNavigate();
  const [modules, setModules] = useState(course.modules);
  // The outline's own writes go one after another, each sent with the copy
  // the last one left, so two quick moves aren't taken for someone else's
  // change. While any is on its way, what's shown is the newest move.
  const base = useRef(course.updatedAt);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const pending = useRef(0);
  useEffect(() => {
    base.current = course.updatedAt;
    if (pending.current === 0) setModules(course.modules);
  }, [course.updatedAt, course.modules]);
  const inTurn = <T,>(
    write: () => Promise<T>,
    savedOf: (result: T) => AdminCourse,
  ): Promise<T> => {
    pending.current += 1;
    const run = queue.current
      .catch(() => undefined)
      .then(write)
      .then((result) => {
        base.current = savedOf(result).updatedAt;
        return result;
      })
      .finally(() => {
        pending.current -= 1;
      });
    queue.current = run;
    return run;
  };
  const same = (saved: AdminCourse) => saved;
  // After a failed write: the outline as the last good save left it.
  const lastSaved = () =>
    queryClient.getQueryData(adminCourseOptions(course.id).queryKey)?.modules ??
    course.modules;
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<Place | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (next: AdminModule[]) =>
      inTurn(
        () =>
          adminCourses.outline(course.id, {
            modules: outlineOf(next),
            baseUpdatedAt: base.current,
          }),
        same,
      ),
    onSuccess: keep,
    onError: (error) => {
      setModules(lastSaved());
      toast.error(
        error instanceof ApiError && error.status === 409
          ? "Someone changed this course. Reload to see their changes."
          : failed(error),
      );
    },
  });
  const commit = (next: AdminModule[]) => {
    setModules(next);
    save.mutate(next);
  };
  const updateLesson = useMutation({
    mutationFn: ({
      lessonId,
      input,
    }: {
      lessonId: string;
      input: LessonInput;
    }) =>
      inTurn(() => adminCourses.updateLesson(course.id, lessonId, input), same),
    onSuccess: keep,
    onError: (error) => {
      setModules(lastSaved());
      toast.error(failed(error));
    },
  });
  const removeLesson = useMutation({
    mutationFn: (lessonId: string) =>
      inTurn(() => adminCourses.removeLesson(course.id, lessonId), same),
    onSuccess: (saved) => {
      keep(saved);
      toast.success("Lesson deleted, with its page");
    },
    onError: (error) => toast.error(failed(error)),
  });
  const addLesson = useMutation({
    mutationFn: ({ moduleId, title }: { moduleId: string; title: string }) =>
      inTurn(
        () => adminCourses.addLesson(course.id, { moduleId, title }),
        (added) => added.course,
      ),
    onSuccess: ({ lesson, course: saved }) => {
      keep(saved);
      setAdding(null);
      void navigate({
        to: "/admin/pages/$pageId/edit",
        params: { pageId: lesson.pageId },
      });
    },
    onError: (error) => toast.error(failed(error)),
  });
  const [deleting, setDeleting] = useState<AdminLesson | null>(null);
  // The module or lesson whose timing (or completion) is being set.
  const [timingModule, setTimingModule] = useState<string | null>(null);
  const [timingLesson, setTimingLesson] = useState<string | null>(null);
  const [completing, setCompleting] = useState<string | null>(null);
  const changeLesson = (lessonId: string, input: LessonInput) => {
    setModules((current) =>
      current.map((one) => ({
        ...one,
        lessons: one.lessons.map((item) =>
          item.id === lessonId ? { ...item, ...input } : item,
        ),
      })),
    );
    updateLesson.mutate({ lessonId, input });
  };
  const flat = modules.flatMap((module) =>
    module.lessons.map((lesson, index) => ({
      lesson,
      moduleId: module.id,
      index,
    })),
  );
  const step = (lessonId: string, by: -1 | 1) => {
    const at = flat.findIndex((one) => one.lesson.id === lessonId);
    const here = flat[at];
    if (!here) return;
    const moduleAt = modules.findIndex((one) => one.id === here.moduleId);
    const module = modules[moduleAt];
    if (!module) return;
    if (by === -1) {
      if (here.index > 0)
        return commit(
          moved(modules, lessonId, {
            moduleId: module.id,
            index: here.index - 1,
          }),
        );
      const before = modules[moduleAt - 1];
      if (before)
        commit(
          moved(modules, lessonId, {
            moduleId: before.id,
            index: before.lessons.length,
          }),
        );
    } else {
      if (here.index < module.lessons.length - 1)
        return commit(
          moved(modules, lessonId, {
            moduleId: module.id,
            index: here.index + 2,
          }),
        );
      const after = modules[moduleAt + 1];
      if (after)
        commit(moved(modules, lessonId, { moduleId: after.id, index: 0 }));
    }
  };
  const moveModule = (index: number, by: -1 | 1) => {
    const next = [...modules];
    const [module] = next.splice(index, 1);
    if (!module) return;
    next.splice(index + by, 0, module);
    commit(next);
  };
  const drop = (to: Place) => {
    if (dragging) commit(moved(modules, dragging, to));
    setDragging(null);
    setOver(null);
  };
  let number = 0;
  return (
    <div className="grid gap-4">
      <p className="text-muted-foreground leading-[1.6]">
        Each lesson is a page in the course's folder. Drag lessons to reorder
        them; the syllabus follows everywhere. Free previews open to anyone,
        signed in or not. A lesson shows once its page is published.
      </p>
      {modules.map((module, moduleIndex) => (
        <section
          key={module.id}
          aria-label={`Module ${moduleIndex + 1}`}
          className="overflow-hidden rounded-xl border border-(--fr-card-border) bg-card"
        >
          <div className="flex items-center gap-2 border-(--fr-card-border) border-b px-3 py-2">
            <span className="grid size-6 shrink-0 place-items-center rounded-full bg-muted text-[11px] tabular-nums">
              {moduleIndex + 1}
            </span>
            <InlineText
              label={`Module ${moduleIndex + 1} title`}
              value={module.title}
              max={courseLimits.moduleTitle}
              disabled={readOnly}
              className="font-[550]"
              onSave={(title) =>
                commit(
                  modules.map((one) =>
                    one.id === module.id ? { ...one, title } : one,
                  ),
                )
              }
            />
            <ReleaseBadge rule={module.release} />
            <span className="whitespace-nowrap text-(--fr-text-muted) text-[11px] tabular-nums">
              {module.lessons.length}{" "}
              {module.lessons.length === 1 ? "lesson" : "lessons"}
            </span>
            {!readOnly && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Module ${moduleIndex + 1} actions`}
                  >
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => setTimingModule(module.id)}>
                    When it opens…
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    disabled={moduleIndex === 0}
                    onSelect={() => moveModule(moduleIndex, -1)}
                  >
                    Move up
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={moduleIndex === modules.length - 1}
                    onSelect={() => moveModule(moduleIndex, 1)}
                  >
                    Move down
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    disabled={module.lessons.length > 0 || modules.length === 1}
                    onSelect={() =>
                      commit(modules.filter((one) => one.id !== module.id))
                    }
                  >
                    {module.lessons.length
                      ? "Delete (move its lessons first)"
                      : "Delete module"}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
          <ol
            className="grid"
            onDragOver={(event) => {
              if (!dragging) return;
              event.preventDefault();
              if (event.target === event.currentTarget)
                setOver({ moduleId: module.id, index: module.lessons.length });
            }}
            onDrop={(event) => {
              event.preventDefault();
              drop(
                over ?? { moduleId: module.id, index: module.lessons.length },
              );
            }}
          >
            {module.lessons.length === 0 && (
              <li className="px-4 py-3 text-(--fr-text-muted)">
                No lessons yet{readOnly ? "." : ". Add one, or drag one here."}
              </li>
            )}
            {module.lessons.map((lesson, index) => {
              number += 1;
              const here =
                over?.moduleId === module.id &&
                over.index === index &&
                dragging !== lesson.id;
              return (
                <LessonRow
                  key={lesson.id}
                  lesson={lesson}
                  number={number}
                  readOnly={readOnly}
                  dropBefore={here}
                  dragging={dragging === lesson.id}
                  first={number === 1}
                  last={number === flat.length}
                  onDragStart={() => setDragging(lesson.id)}
                  onDragEnd={() => {
                    setDragging(null);
                    setOver(null);
                  }}
                  onDragOver={(after) =>
                    setOver({
                      moduleId: module.id,
                      index: index + (after ? 1 : 0),
                    })
                  }
                  onStep={(by) => step(lesson.id, by)}
                  onUpdate={(input) => changeLesson(lesson.id, input)}
                  onTiming={() => setTimingLesson(lesson.id)}
                  onCompletion={() => setCompleting(lesson.id)}
                  onDelete={() => setDeleting(lesson)}
                />
              );
            })}
            {over?.moduleId === module.id &&
              over.index === module.lessons.length && (
                <li
                  aria-hidden="true"
                  className="mx-3 h-0.5 rounded bg-(--fr-accent,#3b82f6)"
                />
              )}
          </ol>
          {!readOnly && (
            <div className="border-(--fr-card-border) border-t px-3 py-2">
              {adding === module.id ? (
                <AddLesson
                  busy={addLesson.isPending}
                  onCancel={() => setAdding(null)}
                  onAdd={(title) =>
                    addLesson.mutate({ moduleId: module.id, title })
                  }
                />
              ) : (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={module.id.startsWith("new:") || save.isPending}
                  onClick={() => setAdding(module.id)}
                >
                  <Plus />
                  Add lesson
                </Button>
              )}
            </div>
          )}
        </section>
      ))}
      {!readOnly && modules.length < courseLimits.modules && (
        <div>
          <Button
            variant="secondary"
            loading={save.isPending}
            onClick={() =>
              commit([
                ...modules,
                {
                  id: `new:${Date.now()}`,
                  title: `Module ${modules.length + 1}`,
                  lessons: [],
                },
              ])
            }
          >
            <Plus />
            Add module
          </Button>
        </div>
      )}
      <OutlineTiming
        modules={modules}
        course={{
          id: course.id,
          cohorts: course.cohorts ?? [],
          withoutCohort: course.withoutCohort ?? 0,
        }}
        timingModule={timingModule}
        timingLesson={timingLesson}
        completing={completing}
        onClose={() => {
          setTimingModule(null);
          setTimingLesson(null);
          setCompleting(null);
        }}
        onModule={(moduleId, release) =>
          commit(
            modules.map((one) =>
              one.id === moduleId ? { ...one, release } : one,
            ),
          )
        }
        onLesson={changeLesson}
      />
      <AlertDialog
        open={!!deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
      >
        <AlertDialogContent>
          <AlertDialogTitle>Delete {deleting?.title}?</AlertDialogTitle>
          <AlertDialogDescription>
            Its page goes with it, and so does everyone's progress in it. This
            can't be undone.
          </AlertDialogDescription>
          <div className="flex justify-end gap-2.5">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deleting) removeLesson.mutate(deleting.id);
                setDeleting(null);
              }}
            >
              Delete
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function LessonRow({
  lesson,
  number,
  readOnly,
  dropBefore,
  dragging,
  first,
  last,
  onDragStart,
  onDragEnd,
  onDragOver,
  onStep,
  onUpdate,
  onTiming,
  onCompletion,
  onDelete,
}: {
  lesson: AdminLesson;
  number: number;
  readOnly: boolean;
  dropBefore: boolean;
  dragging: boolean;
  first: boolean;
  last: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
  onDragOver: (after: boolean) => void;
  onStep: (by: -1 | 1) => void;
  onUpdate: (input: LessonInput) => void;
  onTiming: () => void;
  onCompletion: () => void;
  onDelete: () => void;
}) {
  const minutesId = useId();
  const previewId = useId();
  const [minutes, setMinutes] = useState(lesson.minutes?.toString() ?? "");
  useEffect(
    () => setMinutes(lesson.minutes?.toString() ?? ""),
    [lesson.minutes],
  );
  const saveMinutes = () => {
    const typed = minutes.trim();
    const value = typed ? Math.round(Number(typed)) : null;
    if (
      value !== null &&
      (!Number.isFinite(value) || value < 1 || value > courseLimits.minutes)
    ) {
      toast.error("Use 1 to 600 minutes");
      setMinutes(lesson.minutes?.toString() ?? "");
      return;
    }
    if (value !== lesson.minutes) onUpdate({ minutes: value });
  };
  return (
    <li
      draggable={!readOnly}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", lesson.id);
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      onDragOver={(event) => {
        event.preventDefault();
        event.stopPropagation();
        const box = event.currentTarget.getBoundingClientRect();
        onDragOver(event.clientY > box.top + box.height / 2);
      }}
      className={`relative flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-1.5 ${dragging ? "opacity-40" : ""}`}
    >
      {dropBefore && (
        <span
          aria-hidden="true"
          className="absolute inset-x-3 top-0 h-0.5 rounded bg-(--fr-accent,#3b82f6)"
        />
      )}
      {!readOnly && (
        <GripVertical
          aria-hidden="true"
          className="size-3.5 shrink-0 cursor-grab text-(--fr-text-muted)"
        />
      )}
      <span className="w-5 shrink-0 text-right text-(--fr-text-muted) tabular-nums">
        {number}.
      </span>
      <InlineText
        label={`Lesson ${number} title`}
        value={lesson.title}
        max={courseLimits.lessonTitle}
        disabled={readOnly}
        className="min-w-40 flex-1"
        onSave={(title) => onUpdate({ title })}
      />
      <LessonState lesson={lesson} />
      {!lesson.preview && <ReleaseBadge rule={lesson.release} />}
      <QuizBadge
        completeWhen={lesson.completeWhen}
        problem={lesson.quizProblem}
      />
      <span className="flex items-center gap-1.5 whitespace-nowrap text-[11px] text-muted-foreground">
        <Switch
          id={previewId}
          checked={lesson.preview}
          disabled={readOnly}
          aria-label={`Lesson ${number} is a free preview`}
          onCheckedChange={(preview) => onUpdate({ preview })}
        />
        <label htmlFor={previewId}>Free preview</label>
      </span>
      <span className="flex items-center gap-1">
        <label htmlFor={minutesId} className="sr-only">
          Lesson {number} length in minutes
        </label>
        <Input
          id={minutesId}
          inputMode="numeric"
          className="h-7 w-12 px-1.5 text-right tabular-nums"
          placeholder="—"
          value={minutes}
          disabled={readOnly}
          onChange={(event) =>
            setMinutes(event.target.value.replace(/[^0-9]/g, ""))
          }
          onBlur={saveMinutes}
          onKeyDown={(event) => {
            if (event.key === "Enter")
              (event.target as HTMLInputElement).blur();
          }}
        />
        <span className="text-(--fr-text-muted) text-[11px]">min</span>
      </span>
      <Button asChild variant="ghost" size="sm">
        <Link to="/admin/pages/$pageId/edit" params={{ pageId: lesson.pageId }}>
          <PenLine />
          <span className="max-sm:sr-only">Edit</span>
        </Link>
      </Button>
      {!readOnly && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Lesson ${number} actions`}
            >
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={onTiming}>
              When it opens…
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onCompletion}>
              How it's completed…
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled={first} onSelect={() => onStep(-1)}>
              Move up
            </DropdownMenuItem>
            <DropdownMenuItem disabled={last} onSelect={() => onStep(1)}>
              Move down
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onDelete}>
              Delete lesson
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </li>
  );
}

/** The outline's timing and completion dialogs, for whichever one is open. */
function OutlineTiming({
  modules,
  course,
  timingModule,
  timingLesson,
  completing,
  onClose,
  onModule,
  onLesson,
}: {
  modules: AdminModule[];
  course: TimingCourse;
  timingModule: string | null;
  timingLesson: string | null;
  completing: string | null;
  onClose: () => void;
  onModule: (moduleId: string, release: AdminModule["release"]) => void;
  onLesson: (lessonId: string, input: LessonInput) => void;
}) {
  const module = modules.find((one) => one.id === timingModule);
  const lessonAt = (id: string | null) => {
    for (const one of modules) {
      const lesson = one.lessons.find((item) => item.id === id);
      if (lesson) return { lesson, module: one };
    }
    return null;
  };
  const timed = lessonAt(timingLesson);
  const completed = lessonAt(completing)?.lesson;
  return (
    <>
      <ReleaseDialog
        open={!!module}
        of="module"
        name={module?.title ?? "this module"}
        rule={module?.release}
        course={course}
        onClose={onClose}
        onSave={(release) => {
          if (module) onModule(module.id, release);
          onClose();
        }}
      />
      <ReleaseDialog
        open={!!timed}
        of="lesson"
        name={timed?.lesson.title ?? "this lesson"}
        rule={timed?.lesson.release}
        inherited={timed?.module.release ?? null}
        course={course}
        onClose={onClose}
        onSave={(release) => {
          if (timed) onLesson(timed.lesson.id, { release });
          onClose();
        }}
      />
      <CompletionDialog
        open={!!completed}
        name={completed?.title ?? "this lesson"}
        completeWhen={completed?.completeWhen}
        quizFormId={completed?.quizFormId}
        problem={completed?.quizProblem}
        onClose={onClose}
        onSave={(input) => {
          if (completed) onLesson(completed.id, input);
          onClose();
        }}
      />
    </>
  );
}

function LessonState({ lesson }: { lesson: AdminLesson }) {
  if (lesson.status === "draft") return <Badge variant="neutral">Draft</Badge>;
  if (lesson.hasUnpublishedChanges)
    return <Badge variant="outline">Unpublished changes</Badge>;
  return <Badge variant="success">Published</Badge>;
}

/** Text that saves when it's left or Enter is pressed; Escape puts it back. */
function InlineText({
  label,
  value,
  max,
  disabled,
  className,
  onSave,
}: {
  label: string;
  value: string;
  max: number;
  disabled: boolean;
  className?: string;
  onSave: (value: string) => void;
}) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <Input
      aria-label={label}
      value={text}
      maxLength={max}
      disabled={disabled}
      className={`h-7 border-transparent bg-transparent px-1.5 shadow-none hover:border-(--fr-card-border) focus-visible:border-(--fr-card-border) ${className ?? ""}`}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => {
        const next = text.trim();
        if (!next) return setText(value);
        if (next !== value) onSave(next);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") (event.target as HTMLInputElement).blur();
        if (event.key === "Escape") {
          setText(value);
          requestAnimationFrame(() =>
            (event.target as HTMLInputElement).blur(),
          );
        }
      }}
    />
  );
}

function AddLesson({
  busy,
  onAdd,
  onCancel,
}: {
  busy: boolean;
  onAdd: (title: string) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState("");
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (title.trim()) onAdd(title.trim());
      }}
    >
      <Input
        autoFocus
        aria-label="New lesson's title"
        placeholder="Lesson title"
        maxLength={courseLimits.lessonTitle}
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        onKeyDown={(event) => event.key === "Escape" && onCancel()}
      />
      <Button type="submit" size="sm" loading={busy} disabled={!title.trim()}>
        Add and write it
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Cancel"
        onClick={onCancel}
      >
        <X />
      </Button>
    </form>
  );
}

// --- Details -------------------------------------------------------------------

type DetailsDraft = {
  title: string;
  slug: string;
  summary: string;
  about: string;
  cover: string;
  coverAlt: string;
  teachers: string[];
  outcomes: string;
  faq: CourseFaq[];
  followUp: boolean;
  followHeading: string;
  followText: string;
  followLabel: string;
  followHref: string;
  certificates: boolean;
  comments: boolean;
  seoTitle: string;
  seoDescription: string;
};

const draftOf = (course: AdminCourse): DetailsDraft => ({
  title: course.title,
  slug: course.slug,
  summary: course.summary,
  about: course.about,
  cover: course.cover?.src ?? "",
  coverAlt: course.cover?.alt ?? "",
  teachers: course.teachers,
  outcomes: course.outcomes.join("\n"),
  faq: course.faq,
  followUp: !!course.followUp,
  followHeading: course.followUp?.heading ?? "",
  followText: course.followUp?.text ?? "",
  followLabel: course.followUp?.label ?? "",
  followHref: course.followUp?.href ?? "",
  certificates: course.certificates,
  comments: course.comments ?? true,
  seoTitle: course.seoTitle,
  seoDescription: course.seoDescription,
});

const inputOf = (draft: DetailsDraft): CourseInput => ({
  title: draft.title,
  slug: finalSlug(draft.slug),
  summary: draft.summary,
  about: draft.about,
  cover: draft.cover.trim()
    ? { src: draft.cover.trim(), alt: draft.coverAlt }
    : null,
  teachers: draft.teachers,
  outcomes: draft.outcomes
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean),
  faq: draft.faq.filter((item) => item.question.trim() || item.answer.trim()),
  followUp: draft.followUp
    ? {
        heading: draft.followHeading,
        text: draft.followText,
        label: draft.followLabel,
        href: draft.followHref,
      }
    : null,
  certificates: draft.certificates,
  comments: draft.comments,
  seoTitle: draft.seoTitle,
  seoDescription: draft.seoDescription,
});

function Details({
  course,
  readOnly,
}: {
  course: AdminCourse;
  readOnly: boolean;
}) {
  const list = useQuery(adminCoursesOptions);
  const authors = list.data?.authors ?? [];
  const ids = {
    title: useId(),
    slug: useId(),
    summary: useId(),
    about: useId(),
    alt: useId(),
    outcomes: useId(),
    follow: useId(),
    heading: useId(),
    text: useId(),
    label: useId(),
    href: useId(),
    certificates: useId(),
    comments: useId(),
    seoTitle: useId(),
    seoDescription: useId(),
  };
  const saved = useMemo(() => draftOf(course), [course]);
  const [draft, setDraft] = useState(saved);
  const [problems, setProblems] = useState<Map<string, string>>(new Map());
  const [serverError, setServerError] = useState<string | null>(null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const set = <K extends keyof DetailsDraft>(key: K, value: DetailsDraft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));
  const issue = (...path: (string | number)[]) =>
    problems.get(path.join(".")) ?? null;
  const save = useMutation({
    mutationFn: (input: CourseInput) =>
      adminCourses.update(course.id, {
        ...input,
        baseUpdatedAt: course.updatedAt,
      }),
    onSuccess: (next) => {
      keep(next);
      toast.success("Saved");
    },
    onError: (error) => {
      if (
        error instanceof ApiError &&
        error.status === 409 &&
        /address|slug/i.test(error.message)
      )
        setProblems(new Map([["slug", error.message]]));
      else setServerError(failed(error));
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setServerError(null);
    const input = inputOf(draft);
    const parsed = courseInputSchema.safeParse(input);
    if (!parsed.success) {
      setProblems(
        new Map(
          parsed.error.issues.map((one) => [one.path.join("."), one.message]),
        ),
      );
      return;
    }
    setProblems(new Map());
    save.mutate(input);
  };
  return (
    <form noValidate className="grid gap-7.5" onSubmit={submit}>
      <fieldset disabled={readOnly} className="contents">
        <legend className="sr-only">Details</legend>
        {serverError && (
          <Alert tone="danger" title="Not saved">
            {serverError}
          </Alert>
        )}
        <SettingsCard title="Course">
          <Field label="Title" htmlFor={ids.title} error={issue("title")}>
            <Input
              id={ids.title}
              value={draft.title}
              maxLength={courseLimits.title}
              onChange={(event) => set("title", event.target.value)}
            />
          </Field>
          <Field
            label="Address"
            htmlFor={ids.slug}
            hint={
              course.status === "published"
                ? "Changing it moves every lesson too; the old addresses redirect."
                : undefined
            }
            error={issue("slug")}
          >
            <PrefixedInput
              id={ids.slug}
              prefix="/courses/"
              value={draft.slug}
              maxLength={courseLimits.slug}
              spellCheck={false}
              onChange={(event) => set("slug", typedSlug(event.target.value))}
              onBlur={() => set("slug", finalSlug(draft.slug))}
            />
          </Field>
          <Field
            label="Summary"
            htmlFor={ids.summary}
            optional
            hint="A sentence or two under the title, and on its card at /courses."
            error={issue("summary")}
          >
            <Textarea
              id={ids.summary}
              rows={2}
              value={draft.summary}
              maxLength={courseLimits.summary}
              onChange={(event) => set("summary", event.target.value)}
            />
          </Field>
          <Field
            label="About"
            htmlFor={ids.about}
            optional
            hint="Who it's for and what it covers, above the outcomes."
            error={issue("about")}
          >
            <Textarea
              id={ids.about}
              rows={4}
              value={draft.about}
              maxLength={courseLimits.about}
              onChange={(event) => set("about", event.target.value)}
            />
          </Field>
          <ImageField
            label="Cover"
            hint="4 × 3 works best. Shown in the course's hero and on its card."
            value={draft.cover}
            disabled={readOnly}
            onChange={(value) => set("cover", value)}
          />
          {draft.cover.trim() && (
            <Field
              label="Cover description"
              htmlFor={ids.alt}
              optional
              error={issue("cover", "alt")}
            >
              <Input
                id={ids.alt}
                value={draft.coverAlt}
                maxLength={300}
                placeholder="What the image shows, for screen readers"
                onChange={(event) => set("coverAlt", event.target.value)}
              />
            </Field>
          )}
        </SettingsCard>

        {/* Its page's design (PRD 156, part C2): saved on its own, not
            with the details. */}
        <PageDesignCard
          kind={courseDesignKind}
          item={course}
          extra={undefined}
          note={
            course.inPageTest
              ? "A split test of this course's page is running or paused, so another design, or another default, takes the course out of it."
              : undefined
          }
        />

        <SettingsCard
          title="Teacher"
          description="Authors from the answers library, with their photo and bio. Add one in Admin → Answers."
        >
          {authors.length === 0 ? (
            <p className="text-muted-foreground">No authors yet.</p>
          ) : (
            <GroupField label="Taught by">
              {authors.map((author) => (
                <CheckboxField
                  key={author.id}
                  label={author.name}
                  description={`/authors/${author.slug}`}
                  checked={draft.teachers.includes(author.id)}
                  disabled={
                    readOnly ||
                    (!draft.teachers.includes(author.id) &&
                      draft.teachers.length >= courseLimits.teachers)
                  }
                  onCheckedChange={(on) =>
                    set(
                      "teachers",
                      on
                        ? [...draft.teachers, author.id]
                        : draft.teachers.filter((id) => id !== author.id),
                    )
                  }
                />
              ))}
            </GroupField>
          )}
        </SettingsCard>

        <SettingsCard title="What students will be able to do">
          <Field
            label="Outcomes"
            htmlFor={ids.outcomes}
            optional
            hint={`One per line, up to ${courseLimits.outcomes}. Start each with a verb: "Price an offer people switch for".`}
            error={issue("outcomes")}
          >
            <Textarea
              id={ids.outcomes}
              rows={5}
              value={draft.outcomes}
              onChange={(event) => set("outcomes", event.target.value)}
            />
          </Field>
        </SettingsCard>

        <SettingsCard
          title="Questions"
          description="Shown on the course page, and to search as FAQ."
        >
          {draft.faq.map((item, index) => (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: rows have no id, and are only added or removed at a place
              key={index}
              className="grid gap-2 rounded-lg border border-(--fr-card-border) p-3"
            >
              <span className="flex items-center gap-2">
                <Input
                  aria-label={`Question ${index + 1}`}
                  placeholder="Question"
                  value={item.question}
                  maxLength={courseLimits.question}
                  aria-invalid={!!issue("faq", index, "question") || undefined}
                  onChange={(event) =>
                    set(
                      "faq",
                      draft.faq.map((one, at) =>
                        at === index
                          ? { ...one, question: event.target.value }
                          : one,
                      ),
                    )
                  }
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove question ${index + 1}`}
                  onClick={() =>
                    set(
                      "faq",
                      draft.faq.filter((_, at) => at !== index),
                    )
                  }
                >
                  <X />
                </Button>
              </span>
              <Textarea
                aria-label={`Answer ${index + 1}`}
                placeholder="Answer"
                rows={3}
                value={item.answer}
                maxLength={courseLimits.answer}
                aria-invalid={!!issue("faq", index, "answer") || undefined}
                onChange={(event) =>
                  set(
                    "faq",
                    draft.faq.map((one, at) =>
                      at === index
                        ? { ...one, answer: event.target.value }
                        : one,
                    ),
                  )
                }
              />
              {(issue("faq", index, "question") ||
                issue("faq", index, "answer")) && (
                <p className="text-(--fr-danger) text-[11px]">
                  {issue("faq", index, "question") ??
                    issue("faq", index, "answer")}
                </p>
              )}
            </div>
          ))}
          {draft.faq.length < courseLimits.faq && (
            <div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() =>
                  set("faq", [...draft.faq, { question: "", answer: "" }])
                }
              >
                <Plus />
                Add a question
              </Button>
            </div>
          )}
        </SettingsCard>

        <SettingsCard
          title="After the last lesson"
          description="What a student gets when they finish: a certificate if you give them, and one honest next step (another course, a product or any page)."
        >
          <div className="grid gap-1">
            <span className="flex items-center gap-2.5">
              <Switch
                id={ids.certificates}
                checked={draft.certificates}
                disabled={readOnly}
                onCheckedChange={(on) => set("certificates", on)}
              />
              <label htmlFor={ids.certificates} className="text-foreground">
                Give a certificate of completion
              </label>
            </span>
            <p className="pl-9.5 text-[12px] text-muted-foreground">
              Students who finish every lesson get a certificate with their
              name, a PDF and a public link anyone can check. Turning this off
              stops new ones; certificates already given keep working.
            </p>
          </div>
          <span className="flex items-center gap-2.5">
            <Switch
              id={ids.follow}
              checked={draft.followUp}
              disabled={readOnly}
              onCheckedChange={(on) => set("followUp", on)}
            />
            <label htmlFor={ids.follow} className="text-foreground">
              Offer a next step
            </label>
          </span>
          {draft.followUp && (
            <>
              <Field
                label="Heading"
                htmlFor={ids.heading}
                error={issue("followUp", "heading")}
              >
                <Input
                  id={ids.heading}
                  value={draft.followHeading}
                  maxLength={courseLimits.followLabel}
                  onChange={(event) => set("followHeading", event.target.value)}
                />
              </Field>
              <Field
                label="Text"
                htmlFor={ids.text}
                optional
                error={issue("followUp", "text")}
              >
                <Textarea
                  id={ids.text}
                  rows={2}
                  value={draft.followText}
                  maxLength={courseLimits.followText}
                  onChange={(event) => set("followText", event.target.value)}
                />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  label="Button"
                  htmlFor={ids.label}
                  error={issue("followUp", "label")}
                >
                  <Input
                    id={ids.label}
                    value={draft.followLabel}
                    maxLength={courseLimits.followLabel}
                    onChange={(event) => set("followLabel", event.target.value)}
                  />
                </Field>
                <Field
                  label="Goes to"
                  htmlFor={ids.href}
                  error={issue("followUp", "href")}
                >
                  <Input
                    id={ids.href}
                    value={draft.followHref}
                    placeholder="/products/…"
                    spellCheck={false}
                    onChange={(event) => set("followHref", event.target.value)}
                  />
                </Field>
              </div>
            </>
          )}
        </SettingsCard>

        <SettingsCard
          title="Comments"
          description="Members discuss each lesson under it. Admin → Comments holds the moderation and the site's switch."
        >
          <div className="grid gap-1">
            <span className="flex items-center gap-2.5">
              <Switch
                id={ids.comments}
                checked={draft.comments}
                disabled={readOnly}
                onCheckedChange={(on) => set("comments", on)}
              />
              <label htmlFor={ids.comments} className="text-foreground">
                Comments on its lessons
              </label>
            </span>
            <p className="pl-9.5 text-[12px] text-muted-foreground">
              Students who can open a lesson comment under it and reply one
              level deep; its teachers' comments are marked. Turning this off
              hides them; nothing is deleted.
            </p>
          </div>
        </SettingsCard>

        <SettingsCard
          title="Search"
          description="Blank uses the title and summary."
        >
          <Field
            label="Title in search"
            htmlFor={ids.seoTitle}
            optional
            error={issue("seoTitle")}
          >
            <Input
              id={ids.seoTitle}
              value={draft.seoTitle}
              maxLength={courseLimits.seoTitle}
              onChange={(event) => set("seoTitle", event.target.value)}
            />
          </Field>
          <Field
            label="Description in search"
            htmlFor={ids.seoDescription}
            optional
            error={issue("seoDescription")}
          >
            <Textarea
              id={ids.seoDescription}
              rows={2}
              value={draft.seoDescription}
              maxLength={courseLimits.seoDescription}
              onChange={(event) => set("seoDescription", event.target.value)}
            />
          </Field>
        </SettingsCard>
      </fieldset>
      {!readOnly && (
        <SaveBar
          dirty={dirty}
          busy={save.isPending}
          onDiscard={() => {
            setDraft(saved);
            setProblems(new Map());
            setServerError(null);
          }}
        />
      )}
    </form>
  );
}

function SaveBar({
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

// --- Access ----------------------------------------------------------------

const noFeature = "none";
const noLevel = "none";

function AccessTab({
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
