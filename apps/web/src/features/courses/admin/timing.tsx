/*
 * When a module or lesson opens, and how a lesson is completed (PRD 99,
 * part B1), set from the outline's menus and the lesson's page settings.
 *
 * - A module opens when someone enrols, some days after, on a date, or
 *   some days after their cohort starts. A lesson follows its module unless
 *   it has its own rule.
 * - A lesson is completed by its tick (or watching to the end), or by
 *   passing a quiz: a form in quiz mode.
 *
 * The server checks every rule and seals an unopened lesson's content.
 */
import {
  type Cohort,
  type LessonCompletion,
  type ReleaseRule,
  releaseLimits,
  releaseWords,
} from "@repo/contracts";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  Input,
  RadioCards,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  CalendarDays,
  CircleCheck,
  Clock,
  ListChecks,
  TriangleAlert,
  Undo2,
  Users,
} from "lucide-react";
import { useEffect, useId, useState } from "react";
import { ApiError } from "../../../lib/auth-client";
import { queryClient } from "../../../lib/query-client";
import { formsOptions } from "../../forms/api";
import { adminCourses } from "../queries";

/** The course a timing dialog is for: its cohorts and who's in none. */
export type TimingCourse = {
  id: string;
  cohorts: Cohort[];
  withoutCohort: number;
};

type Choice = "follow" | "enrolment" | "cohort" | "date";

/** A date input's value (local), from a stored ISO time. */
export function dayOf(iso: string) {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
}

/** Midnight at the start of a picked day, where the admin is. */
export function isoOf(day: string) {
  const at = new Date(`${day}T00:00:00`);
  return Number.isNaN(at.getTime()) ? null : at.toISOString();
}

/** "3 days after enrolment", with a clock: shown beside a timed module or lesson. */
export function ReleaseBadge({
  rule,
}: {
  rule: ReleaseRule | null | undefined;
}) {
  if (!rule) return null;
  return (
    <Badge variant="tint" className="gap-1" title="When it opens">
      <Clock className="size-3" aria-hidden="true" />
      {releaseWords(rule)}
    </Badge>
  );
}

/**
 * "Quiz": a lesson completed by passing a quiz. While its quiz can't be
 * taken (the form closed, out of quiz mode, or with no answer set), a
 * warning says why: students tick the lesson as usual until it can.
 */
export function QuizBadge({
  completeWhen,
  problem,
}: {
  completeWhen: LessonCompletion | undefined;
  problem?: string | null;
}) {
  if (completeWhen !== "quiz") return null;
  if (problem)
    return (
      <Badge variant="warning" className="gap-1" title={problem}>
        <TriangleAlert className="size-3" aria-hidden="true" />
        Quiz off
        <span className="sr-only">: {problem}</span>
      </Badge>
    );
  return (
    <Badge variant="outline" className="gap-1" title="Completed by a quiz">
      <ListChecks className="size-3" aria-hidden="true" />
      Quiz
    </Badge>
  );
}

/** Why a lesson's quiz can't be taken now, under its settings. */
export function QuizProblem({ problem }: { problem?: string | null }) {
  if (!problem) return null;
  return (
    <p
      role="note"
      className="flex items-start gap-2 text-(--fr-warning) text-[13px] leading-[1.5]"
    >
      <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
      <span>{problem}</span>
    </p>
  );
}

/**
 * Students in no cohort, with a cohort timer: theirs counts from when they
 * enrolled. An admin can move them all into one cohort at once.
 */
function Cohortless({ course }: { course: TimingCourse }) {
  const [cohortId, setCohortId] = useState(course.cohorts[0]?.id ?? "");
  const move = useMutation({
    mutationFn: () => adminCourses.moveCohortless(course.id, cohortId),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({
        queryKey: ["admin", "courses", course.id],
      });
      const to = course.cohorts.find((one) => one.id === cohortId)?.name;
      toast.success(
        `Moved ${result.moved} ${result.moved === 1 ? "student" : "students"} to ${to ?? "the cohort"}`,
      );
    },
    onError: (error) =>
      toast.error(
        error instanceof ApiError
          ? error.message
          : "That didn't save. Check your connection and try again.",
      ),
  });
  const count = course.withoutCohort;
  const who = `${count} ${count === 1 ? "student is" : "students are"}`;
  return (
    <div className="grid gap-2 rounded-md border border-(--fr-border,var(--border)) p-3">
      <p className="text-[13px] leading-[1.5]">
        {who} in no cohort: for them, this counts from when they enrolled.
      </p>
      {course.cohorts.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <Select value={cohortId} onValueChange={setCohortId}>
            <SelectTrigger aria-label="Cohort to move them to" className="w-48">
              <SelectValue placeholder="Pick a cohort" />
            </SelectTrigger>
            <SelectContent>
              {course.cohorts.map((cohort) => (
                <SelectItem key={cohort.id} value={cohort.id}>
                  {cohort.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={!cohortId}
            loading={move.isPending}
            onClick={() => move.mutate()}
          >
            Move them there
          </Button>
        </div>
      )}
    </div>
  );
}

/**
 * When a module or lesson opens. A lesson can follow its module (null);
 * a module's "when they enrol" is stored as no rule.
 */
export function ReleaseDialog({
  open,
  of,
  name,
  rule,
  inherited,
  course,
  busy,
  onSave,
  onClose,
}: {
  open: boolean;
  of: "module" | "lesson";
  name: string;
  rule: ReleaseRule | null | undefined;
  /** For a lesson: its module's rule, which it follows without its own. */
  inherited?: ReleaseRule | null;
  /** Its course's cohorts and who's in none (undefined: not known here). */
  course?: TimingCourse;
  busy?: boolean;
  onSave: (rule: ReleaseRule | null) => void;
  onClose: () => void;
}) {
  const ids = { days: useId(), date: useId() };
  const [choice, setChoice] = useState<Choice>("enrolment");
  const [days, setDays] = useState("0");
  const [day, setDay] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setProblem(null);
    if (!rule) {
      setChoice(of === "lesson" ? "follow" : "enrolment");
      setDays("0");
      setDay("");
    } else if (rule.after === "date") {
      setChoice("date");
      setDays("0");
      setDay(dayOf(rule.at));
    } else {
      setChoice(rule.after);
      setDays(String(rule.days));
      setDay("");
    }
  }, [open, rule, of]);
  const save = () => {
    if (choice === "follow") return onSave(null);
    if (choice === "date") {
      const at = day ? isoOf(day) : null;
      if (!at) return setProblem("Pick the day it opens");
      return onSave({ after: "date", at });
    }
    const count = Number(days);
    if (!Number.isInteger(count) || count < 0 || count > releaseLimits.days)
      return setProblem(`Use 0 to ${releaseLimits.days} days`);
    // A module that opens on enrolment has no rule at all.
    if (of === "module" && choice === "enrolment" && count === 0)
      return onSave(null);
    onSave({ after: choice, days: count });
  };
  const options = [
    ...(of === "lesson"
      ? [
          {
            value: "follow",
            label: "Follow its module",
            description: `Opens with the module: ${releaseWords(inherited ?? null).toLowerCase()}.`,
            icon: <Undo2 />,
          },
        ]
      : []),
    {
      value: "enrolment",
      label: "After they enrol",
      description: "Straight away, or some days after each person enrols.",
      icon: <Clock />,
    },
    {
      value: "cohort",
      label: "After their cohort starts",
      description:
        "Some days after the start date of the cohort they're in. Without one, from when they enrolled.",
      icon: <Users />,
    },
    {
      value: "date",
      label: "On a date",
      description: "The same day for everyone enrolled.",
      icon: <CalendarDays />,
    },
  ];
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-140">
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <div className="grid gap-1">
            <DialogTitle>When {name} opens</DialogTitle>
            <DialogDescription>
              Until then, students see the date in the syllabus, and the server
              sends none of its content. Free previews open to anyone, whatever
              is set here.
            </DialogDescription>
          </div>
          <RadioCards
            aria-label="When it opens"
            columns={2}
            value={choice}
            onValueChange={(value) => {
              setProblem(null);
              setChoice(value as Choice);
            }}
            options={options}
          />
          {(choice === "enrolment" || choice === "cohort") && (
            <Field
              label="Days after"
              htmlFor={ids.days}
              error={problem}
              hint={
                choice === "cohort" && course?.cohorts.length === 0
                  ? "This course has no cohorts yet: add them in Students. Until then, this counts from when each student enrolled."
                  : Number(days) === 0
                    ? choice === "enrolment"
                      ? "0 opens it as soon as they enrol."
                      : "0 opens it on the cohort's start date."
                    : "Calendar days in the site's time zone: it opens at the start of that day."
              }
            >
              <Input
                id={ids.days}
                inputMode="numeric"
                className="w-24 tabular-nums"
                value={days}
                onChange={(event) =>
                  setDays(event.target.value.replace(/[^0-9]/g, ""))
                }
              />
            </Field>
          )}
          {choice === "cohort" && course && course.withoutCohort > 0 && (
            <Cohortless course={course} />
          )}
          {choice === "date" && (
            <Field
              label="Opens on"
              htmlFor={ids.date}
              error={problem}
              hint="At the start of that day, in your time zone."
            >
              <Input
                id={ids.date}
                type="date"
                className="w-44"
                value={day}
                onChange={(event) => {
                  setProblem(null);
                  setDay(event.target.value);
                }}
              />
            </Field>
          )}
          <DialogFooter>
            <Button variant="secondary" type="button" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** How a lesson is completed: its tick, or passing a quiz (a form in quiz mode). */
export function CompletionDialog({
  open,
  name,
  completeWhen,
  quizFormId,
  problem,
  busy,
  onSave,
  onClose,
}: {
  open: boolean;
  name: string;
  completeWhen: LessonCompletion | undefined;
  quizFormId: string | null | undefined;
  /** Why its saved quiz can't be taken now (the server's word). */
  problem?: string | null;
  busy?: boolean;
  onSave: (input: {
    completeWhen: LessonCompletion;
    quizFormId: string | null;
  }) => void;
  onClose: () => void;
}) {
  const [choice, setChoice] = useState<LessonCompletion>("marked");
  const [formId, setFormId] = useState<string>("");
  const forms = useQuery({ ...formsOptions, enabled: open });
  useEffect(() => {
    if (!open) return;
    setChoice(completeWhen ?? "marked");
    setFormId(quizFormId ?? "");
  }, [open, completeWhen, quizFormId]);
  const quizzes = (forms.data?.forms ?? []).filter(
    (form) => form.quiz || form.id === quizFormId,
  );
  const picked = quizzes.find((form) => form.id === formId);
  const ready = choice === "marked" || !!picked;
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-140">
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!ready) return;
            onSave(
              choice === "quiz"
                ? { completeWhen: "quiz", quizFormId: formId }
                : { completeWhen: "marked", quizFormId: null },
            );
          }}
        >
          <div className="grid gap-1">
            <DialogTitle>How {name} is completed</DialogTitle>
            <DialogDescription>
              Completed lessons count towards a student's progress and the
              course's completion.
            </DialogDescription>
          </div>
          <RadioCards
            aria-label="How it's completed"
            columns={2}
            value={choice}
            onValueChange={(value) => setChoice(value as LessonCompletion)}
            options={[
              {
                value: "marked",
                label: "They mark it complete",
                description:
                  "With its tick, or by watching its video to the end.",
                icon: <CircleCheck />,
              },
              {
                value: "quiz",
                label: "They pass a quiz",
                description:
                  "The quiz shows under the lesson. The server scores it; a pass completes the lesson.",
                icon: <ListChecks />,
              },
            ]}
          />
          {choice === "quiz" &&
            (forms.isPending ? (
              <p className="text-muted-foreground">Loading your forms…</p>
            ) : quizzes.length === 0 ? (
              <p className="text-muted-foreground leading-[1.6]">
                No form is in quiz mode yet.{" "}
                <Link
                  to="/admin/forms"
                  className="text-foreground underline underline-offset-2"
                >
                  Make a form
                </Link>
                , turn on Quiz in its settings and mark each question's right
                answer, then pick it here.
              </p>
            ) : (
              <Field
                label="Quiz"
                hint={
                  picked?.status === "draft"
                    ? "This form is a draft: students can't take it until it's live."
                    : picked?.status === "closed"
                      ? "This form is closed: students can't take it until it's live again."
                      : "Its pass mark and number of tries are set in the form's settings."
                }
              >
                <Select value={formId} onValueChange={setFormId}>
                  <SelectTrigger aria-label="Quiz form" className="max-w-80">
                    <SelectValue placeholder="Pick a form in quiz mode" />
                  </SelectTrigger>
                  <SelectContent>
                    {quizzes.map((form) => (
                      <SelectItem key={form.id} value={form.id}>
                        {form.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            ))}
          {choice === "quiz" && formId === quizFormId && (
            <QuizProblem problem={problem} />
          )}
          <DialogFooter>
            <Button variant="secondary" type="button" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!ready} loading={busy}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
