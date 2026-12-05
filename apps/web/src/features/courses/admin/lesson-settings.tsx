/*
 * Page settings → Lesson (PRD 99, part A): on a lesson's page in the
 * editor, the course and module it's in (a link back to the outline),
 * whether it's a free preview and how long it takes. Its title is the
 * page's title, above. Who can open it comes from the course, so the
 * page's own password and access settings aren't offered.
 *
 * Part B1 adds when it opens (its own rule, or its module's) and how it's
 * completed (its tick, or passing a quiz).
 *
 * PRD 128 adds its chapters: times and titles for its video.
 */
import {
  courseLimits,
  type LessonChapter,
  type LessonUpdate,
  releaseWords,
} from "@repo/contracts";
import { Button, Feedback, Input, PanelSection, Switch } from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { queryClient } from "../../../lib/query-client";
import { adminCourses, lessonPageOptions } from "../queries";
import { ChaptersDialog } from "./chapters";
import { CompletionDialog, QuizProblem, ReleaseDialog } from "./timing";

const noChapters: LessonChapter[] = [];

export function LessonSettings({ pageId }: { pageId: string }) {
  const ids = { preview: useId(), minutes: useId() };
  const found = useQuery(lessonPageOptions(pageId));
  const lesson = found.data?.lesson;
  const [minutes, setMinutes] = useState("");
  const [timing, setTiming] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [marking, setMarking] = useState(false);
  const chapters = lesson?.chapters ?? noChapters;
  useEffect(
    () => setMinutes(lesson?.minutes?.toString() ?? ""),
    [lesson?.minutes],
  );
  const save = useMutation({
    mutationFn: (input: LessonUpdate) => {
      if (!found.data) throw new Error("This page isn't a lesson");
      return adminCourses.updateLesson(
        found.data.course.id,
        found.data.lesson.id,
        input,
      );
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: lessonPageOptions(pageId).queryKey,
      });
      void queryClient.invalidateQueries({ queryKey: ["admin", "courses"] });
    },
  });
  if (!found.data) return null;
  const { course, module } = found.data;
  const saveMinutes = () => {
    const typed = minutes.trim();
    const value = typed ? Math.round(Number(typed)) : null;
    if (
      value !== null &&
      (!Number.isFinite(value) || value < 1 || value > courseLimits.minutes)
    ) {
      setMinutes(lesson?.minutes?.toString() ?? "");
      return;
    }
    if (value !== (lesson?.minutes ?? null)) save.mutate({ minutes: value });
  };
  return (
    <PanelSection title="Lesson">
      <div className="grid gap-2.5 py-1.25 pl-2.5">
        <nav
          aria-label="Lesson in course"
          className="flex min-w-0 flex-wrap items-center gap-1 text-(--fr-text-muted)"
        >
          <Link
            to="/admin/courses/$courseId"
            params={{ courseId: course.id }}
            className="truncate text-foreground underline-offset-2 hover:underline"
          >
            {course.title}
          </Link>
          <ChevronRight className="size-3 shrink-0" aria-hidden />
          <span className="truncate">{module.title}</span>
        </nav>
        <span className="flex items-center justify-between gap-2">
          <label htmlFor={ids.preview} className="text-label">
            Free preview
          </label>
          <Switch
            id={ids.preview}
            checked={lesson?.preview ?? false}
            disabled={save.isPending}
            onCheckedChange={(preview) => save.mutate({ preview })}
          />
        </span>
        <span className="flex items-center justify-between gap-2">
          <label htmlFor={ids.minutes} className="text-label">
            Length in minutes
          </label>
          <Input
            id={ids.minutes}
            inputMode="numeric"
            className="h-7 w-16 text-right tabular-nums"
            placeholder="—"
            value={minutes}
            onChange={(event) =>
              setMinutes(event.target.value.replace(/[^0-9]/g, ""))
            }
            onBlur={saveMinutes}
            onKeyDown={(event) => {
              if (event.key === "Enter")
                (event.target as HTMLInputElement).blur();
            }}
          />
        </span>
        <span className="flex items-center justify-between gap-2">
          <span className="text-label">Opens</span>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 min-w-0 truncate px-1.5"
            disabled={save.isPending || lesson?.preview}
            onClick={() => setTiming(true)}
          >
            {lesson?.preview
              ? "Any time"
              : lesson?.release
                ? releaseWords(lesson.release)
                : "With its module"}
          </Button>
        </span>
        <span className="flex items-center justify-between gap-2">
          <span className="text-label">Completed by</span>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 min-w-0 truncate px-1.5"
            disabled={save.isPending}
            onClick={() => setCompleting(true)}
          >
            {lesson?.completeWhen === "quiz" ? "Passing a quiz" : "Its tick"}
          </Button>
        </span>
        <span className="flex items-center justify-between gap-2">
          <span className="text-label">Chapters</span>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 min-w-0 truncate px-1.5"
            disabled={save.isPending}
            onClick={() => setMarking(true)}
          >
            {chapters.length ? `${chapters.length} set` : "None"}
          </Button>
        </span>
        <QuizProblem problem={lesson?.quizProblem} />
        <p className="text-(--fr-text-muted) leading-[1.5]">
          {lesson?.preview
            ? "Anyone can open this lesson, signed in or not."
            : "Opens to students the course lets in; everyone else sees its offer."}{" "}
          The title above is the lesson's title in the syllabus.
        </p>
        <Feedback error={save.error?.message} />
      </div>
      <ReleaseDialog
        open={timing}
        of="lesson"
        name={lesson?.title ?? "this lesson"}
        rule={lesson?.release}
        busy={save.isPending}
        onClose={() => setTiming(false)}
        onSave={(release) =>
          save.mutate({ release }, { onSuccess: () => setTiming(false) })
        }
      />
      <CompletionDialog
        open={completing}
        name={lesson?.title ?? "this lesson"}
        completeWhen={lesson?.completeWhen}
        quizFormId={lesson?.quizFormId}
        problem={lesson?.quizProblem}
        busy={save.isPending}
        onClose={() => setCompleting(false)}
        onSave={(input) =>
          save.mutate(input, { onSuccess: () => setCompleting(false) })
        }
      />
      <ChaptersDialog
        open={marking}
        name={lesson?.title ?? "this lesson"}
        chapters={chapters}
        busy={save.isPending}
        onClose={() => setMarking(false)}
        onSave={(next) =>
          save.mutate(
            { chapters: next },
            { onSuccess: () => setMarking(false) },
          )
        }
      />
    </PanelSection>
  );
}
