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
  courseLimits,
} from "@repo/contracts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
  Switch,
  toast,
} from "@repo/ui";
import { useMutation } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { GripVertical, MoreHorizontal, PenLine, Plus, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { ApiError } from "../../../lib/auth-client";
import { queryClient } from "../../../lib/query-client";
import { adminCourseOptions, adminCourses } from "../queries";
import { failed, keep } from "./course-shared";
import {
  CompletionDialog,
  QuizBadge,
  ReleaseBadge,
  ReleaseDialog,
  type TimingCourse,
} from "./timing";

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

export function Outline({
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
