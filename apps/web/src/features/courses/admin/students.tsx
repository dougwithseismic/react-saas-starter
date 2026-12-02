/*
 * Admin → Courses → a course → Students (PRD 99, part B1): who's enrolled,
 * which cohort they're in, when they enrolled, how far they've got, when
 * they were last active and how their quizzes went. Above them, the
 * course's cohorts: each starts on its own date, which times the lessons
 * set to open after a cohort starts.
 *
 * The search and cohort filter are in the address (?q=, ?cohort=). Every
 * write goes to the server, which checks the admin role and audits it.
 */
import {
  type AdminCourse,
  type Cohort,
  type CourseStudent,
  type CourseStudents,
  releaseDateWords,
  releaseLimits,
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
  CheckboxField,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Field,
  Input,
  InputGroup,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsCard,
  toast,
} from "@repo/ui";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { MoreHorizontal, Plus, Search, UserPlus, X } from "lucide-react";
import { type FormEvent, useEffect, useId, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { ApiError } from "../../../lib/auth-client";
import { queryClient } from "../../../lib/query-client";
import { relativeTime } from "../../account/shared";
import { adminCourses, courseStudentsOptions } from "../queries";
import { dayOf, isoOf } from "./timing";

const none = "none";
const everyone = "all";

const failed = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : "That didn't save. Check your connection and try again.";

/** The course (its cohorts) and its students, read again after a write. */
function refresh(courseId: string) {
  return queryClient.invalidateQueries({
    queryKey: ["admin", "courses", courseId],
  });
}

const sourceWords: Record<CourseStudent["source"], string> = {
  free: "Free",
  email: "Email",
  plan: "Plan",
  admin: "Added by an admin",
  purchase: "Bought",
  bundle: "Bundle",
  staff: "Staff",
  import: "Imported",
};

export function StudentsTab({
  course,
  readOnly,
}: {
  course: AdminCourse;
  readOnly: boolean;
}) {
  const search = useSearch({ from: "/admin/courses/$courseId" });
  const navigate = useNavigate({ from: "/admin/courses/$courseId" });
  const query = { q: search.q || undefined, cohort: search.cohort };
  const students = useQuery({
    ...courseStudentsOptions(course.id, query),
    placeholderData: keepPreviousData,
  });
  const [typed, setTyped] = useState(search.q ?? "");
  useEffect(() => setTyped(search.q ?? ""), [search.q]);
  // The search follows typing, a moment after it stops.
  useEffect(() => {
    const next = typed.trim();
    if (next === (search.q ?? "")) return;
    const wait = window.setTimeout(
      () =>
        void navigate({
          search: (prev) => ({ ...prev, q: next || undefined }),
          replace: true,
        }),
      300,
    );
    return () => window.clearTimeout(wait);
  }, [typed, search.q, navigate]);
  const data = students.data;
  const cohorts = data?.cohorts ?? course.cohorts ?? [];
  return (
    <div className="grid gap-6">
      <p className="text-muted-foreground leading-[1.6]">
        Everyone enrolled in {course.title}. Put people in a cohort to start
        them together: lessons set to open after a cohort starts count from its
        start date.
      </p>
      <Cohorts course={course} cohorts={cohorts} readOnly={readOnly} />
      {!readOnly && <EnrolSomeone course={course} cohorts={cohorts} />}
      <section className="grid gap-2.5" aria-labelledby="co-students-title">
        <div className="flex flex-wrap items-center gap-2">
          <h2
            id="co-students-title"
            className="mr-auto font-[550] text-[13px] text-foreground"
          >
            Students
            {data ? (
              <span className="ml-1.5 font-normal text-muted-foreground tabular-nums">
                {data.total}
              </span>
            ) : null}
          </h2>
          <InputGroup
            leading={<Search />}
            className="w-full sm:w-56"
            aria-label="Search students by name or email"
            placeholder="Search name or email"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
          />
          <Select
            value={search.cohort ?? everyone}
            onValueChange={(value) =>
              void navigate({
                search: (prev) => ({
                  ...prev,
                  cohort: value === everyone ? undefined : value,
                }),
                replace: true,
              })
            }
          >
            <SelectTrigger
              aria-label="Show a cohort"
              className="w-full sm:w-44"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={everyone}>Every cohort</SelectItem>
              {cohorts.map((cohort) => (
                <SelectItem key={cohort.id} value={cohort.id}>
                  {cohort.name}
                </SelectItem>
              ))}
              <SelectItem value={none}>In no cohort</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {students.isError ? (
          <QueryError error={students.error} retry={() => students.refetch()} />
        ) : !data ? (
          <Loading />
        ) : (
          <StudentList
            course={course}
            data={data}
            readOnly={readOnly}
            filtered={!!(search.q || search.cohort)}
          />
        )}
      </section>
    </div>
  );
}

// --- Cohorts ------------------------------------------------------------------

function Cohorts({
  course,
  cohorts,
  readOnly,
}: {
  course: AdminCourse;
  cohorts: Cohort[];
  readOnly: boolean;
}) {
  const [editing, setEditing] = useState<Cohort | "new" | null>(null);
  const [deleting, setDeleting] = useState<Cohort | null>(null);
  const remove = useMutation({
    mutationFn: (cohort: Cohort) =>
      adminCourses.removeCohort(course.id, cohort.id),
    onSuccess: (_, cohort) => {
      void refresh(course.id);
      toast.success(
        `Deleted ${cohort.name}. Its students are in no cohort now.`,
      );
    },
    onError: (error) => toast.error(failed(error)),
  });
  return (
    <SettingsCard
      title="Cohorts"
      description="A class that starts together. New enrolments join the cohort taking them, if there is one; move anyone between cohorts below."
    >
      {cohorts.length === 0 ? (
        <p className="text-muted-foreground">No cohorts yet.</p>
      ) : (
        <ul className="grid divide-y divide-(--fr-card-border)">
          {cohorts.map((cohort) => (
            <li
              key={cohort.id}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 first:pt-0 last:pb-0"
            >
              <span className="min-w-0 flex-1 truncate font-[550]">
                {cohort.name}
              </span>
              {cohort.enrolling && (
                <Badge variant="success">Taking new enrolments</Badge>
              )}
              <span className="whitespace-nowrap text-muted-foreground tabular-nums">
                {Date.parse(cohort.startsAt) > Date.now()
                  ? "Starts"
                  : "Started"}{" "}
                {releaseDateWords(cohort.startsAt, localZone())}
              </span>
              <span className="whitespace-nowrap text-muted-foreground tabular-nums">
                {cohort.students}{" "}
                {cohort.students === 1 ? "student" : "students"}
              </span>
              {!readOnly && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`${cohort.name} actions`}
                    >
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => setEditing(cohort)}>
                      Edit…
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => setDeleting(cohort)}>
                      Delete cohort
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </li>
          ))}
        </ul>
      )}
      {!readOnly && (
        <div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setEditing("new")}
          >
            <Plus />
            Add cohort
          </Button>
        </div>
      )}
      <CohortDialog
        course={course}
        cohort={editing}
        onClose={() => setEditing(null)}
      />
      <AlertDialog
        open={!!deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
      >
        <AlertDialogContent>
          <AlertDialogTitle>Delete {deleting?.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            {deleting?.students
              ? `Its ${deleting.students} ${deleting.students === 1 ? "student stays" : "students stay"} enrolled, in no cohort. Lessons that open after a cohort starts wait for them until they're in another.`
              : "No one is in it."}
          </AlertDialogDescription>
          <div className="flex justify-end gap-2.5">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deleting) remove.mutate(deleting);
                setDeleting(null);
              }}
            >
              Delete
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsCard>
  );
}

function localZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

function CohortDialog({
  course,
  cohort,
  onClose,
}: {
  course: AdminCourse;
  cohort: Cohort | "new" | null;
  onClose: () => void;
}) {
  const ids = { name: useId(), starts: useId() };
  const [name, setName] = useState("");
  const [day, setDay] = useState("");
  const [enrolling, setEnrolling] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (!cohort) return;
    setProblem(null);
    if (cohort === "new") {
      setName("");
      setDay(dayOf(new Date().toISOString()));
      setEnrolling(true);
    } else {
      setName(cohort.name);
      setDay(dayOf(cohort.startsAt));
      setEnrolling(cohort.enrolling);
    }
  }, [cohort]);
  const save = useMutation({
    mutationFn: (input: {
      name: string;
      startsAt: string;
      enrolling: boolean;
    }) =>
      cohort && cohort !== "new"
        ? adminCourses.updateCohort(course.id, cohort.id, input)
        : adminCourses.createCohort(course.id, input),
    onSuccess: (saved) => {
      void refresh(course.id);
      toast.success(cohort === "new" ? `Added ${saved.name}` : "Cohort saved");
      onClose();
    },
    onError: (error) => setProblem(failed(error)),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return setProblem("Name the cohort");
    const startsAt = day ? isoOf(day) : null;
    if (!startsAt) return setProblem("Pick its start date");
    save.mutate({ name: trimmed, startsAt, enrolling });
  };
  return (
    <Dialog open={!!cohort} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form className="grid gap-4" onSubmit={submit}>
          <div className="grid gap-1">
            <DialogTitle>
              {cohort === "new" ? "Add a cohort" : "Edit cohort"}
            </DialogTitle>
            <DialogDescription>
              Lessons set to open some days after a cohort starts count from
              this date, for everyone in it.
            </DialogDescription>
          </div>
          <Field label="Name" htmlFor={ids.name}>
            <Input
              id={ids.name}
              autoFocus
              maxLength={releaseLimits.cohortName}
              placeholder="January 2027"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          <Field
            label="Starts on"
            htmlFor={ids.starts}
            hint="At the start of that day, in your time zone."
          >
            <Input
              id={ids.starts}
              type="date"
              className="w-44"
              value={day}
              onChange={(event) => setDay(event.target.value)}
            />
          </Field>
          <CheckboxField
            label="New enrolments join this cohort"
            description="One cohort takes new enrolments at a time; this one takes over."
            checked={enrolling}
            onCheckedChange={(checked) => setEnrolling(checked === true)}
          />
          {problem && (
            <p className="text-destructive" role="alert">
              {problem}
            </p>
          )}
          <DialogFooter>
            <Button variant="secondary" type="button" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending}>
              {cohort === "new" ? "Add cohort" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// --- Enrolling someone ------------------------------------------------------

function EnrolSomeone({
  course,
  cohorts,
}: {
  course: AdminCourse;
  cohorts: Cohort[];
}) {
  const emailId = useId();
  const [email, setEmail] = useState("");
  const enrolling = cohorts.find((cohort) => cohort.enrolling);
  const [cohort, setCohort] = useState<string>("");
  const [problem, setProblem] = useState<string | null>(null);
  const enrol = useMutation({
    mutationFn: () =>
      adminCourses.enrolStudent(course.id, {
        email: email.trim(),
        // Unpicked: the cohort taking new enrolments, if any.
        ...(cohort ? { cohortId: cohort === none ? null : cohort } : {}),
      }),
    onSuccess: () => {
      void refresh(course.id);
      toast.success(`Enrolled ${email.trim()}`);
      setEmail("");
      setProblem(null);
    },
    onError: (error) => setProblem(failed(error)),
  });
  return (
    <SettingsCard
      title="Enrol someone"
      description="By their account's email. The course opens for them whatever its access says, until you remove them."
    >
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!email.trim()) return setProblem("Enter their account's email");
          enrol.mutate();
        }}
      >
        <Field
          label="Email"
          htmlFor={emailId}
          className="min-w-0 flex-1 basis-56"
        >
          <Input
            id={emailId}
            type="email"
            autoComplete="off"
            placeholder="student@example.com"
            value={email}
            onChange={(event) => {
              setProblem(null);
              setEmail(event.target.value);
            }}
          />
        </Field>
        {cohorts.length > 0 && (
          <Field label="Cohort" className="w-full sm:w-48">
            <Select
              value={cohort || "auto"}
              onValueChange={(value) =>
                setCohort(value === "auto" ? "" : value)
              }
            >
              <SelectTrigger aria-label="Their cohort">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="auto">
                  {enrolling ? `${enrolling.name} (taking new)` : "No cohort"}
                </SelectItem>
                {cohorts
                  .filter((one) => one.id !== enrolling?.id)
                  .map((one) => (
                    <SelectItem key={one.id} value={one.id}>
                      {one.name}
                    </SelectItem>
                  ))}
                {enrolling && <SelectItem value={none}>No cohort</SelectItem>}
              </SelectContent>
            </Select>
          </Field>
        )}
        <Button type="submit" loading={enrol.isPending}>
          <UserPlus />
          Enrol
        </Button>
      </form>
      {problem && (
        <p className="text-destructive" role="alert">
          {problem}
        </p>
      )}
    </SettingsCard>
  );
}

// --- The list ---------------------------------------------------------------

function StudentList({
  course,
  data,
  readOnly,
  filtered,
}: {
  course: AdminCourse;
  data: CourseStudents;
  readOnly: boolean;
  filtered: boolean;
}) {
  const [removing, setRemoving] = useState<CourseStudent | null>(null);
  const move = useMutation({
    mutationFn: ({
      student,
      cohortId,
    }: {
      student: CourseStudent;
      cohortId: string | null;
    }) => adminCourses.moveStudent(course.id, student.enrolmentId, cohortId),
    onSuccess: () => void refresh(course.id),
    onError: (error) => toast.error(failed(error)),
  });
  const remove = useMutation({
    mutationFn: (student: CourseStudent) =>
      adminCourses.removeStudent(course.id, student.enrolmentId),
    onSuccess: (_, student) => {
      void refresh(course.id);
      toast.success(`Took ${student.name || student.email} off the course`);
    },
    onError: (error) => toast.error(failed(error)),
  });
  if (data.students.length === 0)
    return (
      <p className="rounded-xl border border-(--fr-card-border) bg-card px-4 py-6 text-center text-muted-foreground">
        {filtered
          ? "No one enrolled matches."
          : "No one has enrolled yet. They show here once they do."}
      </p>
    );
  const quizTitle = Object.fromEntries(
    data.quizLessons.map((lesson) => [lesson.id, lesson.title]),
  );
  const dateWords = (iso: string) => releaseDateWords(iso, localZone());
  return (
    <>
      <ol
        className="grid overflow-hidden rounded-xl border border-(--fr-card-border) bg-card"
        aria-label="Students"
      >
        {data.students.map((student) => {
          const share = data.lessons
            ? Math.min(100, Math.round((student.done / data.lessons) * 100))
            : 0;
          return (
            <li
              key={student.enrolmentId}
              data-student={student.email}
              className="grid gap-2 border-(--fr-card-border) border-b px-3 py-2.5 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_11rem_9rem_auto] sm:items-center sm:gap-3"
            >
              <span className="grid min-w-0 gap-0.5">
                <span className="truncate font-[550] text-foreground">
                  {student.name || student.email}
                </span>
                <span className="truncate text-muted-foreground">
                  {student.name ? `${student.email} · ` : ""}
                  {sourceWords[student.source]} · Enrolled{" "}
                  {dateWords(student.enrolledAt)}
                </span>
                {student.quizzes.length > 0 && (
                  <span className="flex flex-wrap gap-1 pt-0.5">
                    {student.quizzes.map((quiz) => (
                      <Badge
                        key={quiz.lessonId}
                        variant={quiz.passed ? "success" : "warning"}
                        className="max-w-full"
                        title={`${quiz.attempts} ${quiz.attempts === 1 ? "try" : "tries"}`}
                      >
                        <span className="truncate">
                          {quizTitle[quiz.lessonId] ?? "Quiz"}: {quiz.best}%{" "}
                          {quiz.passed ? "passed" : "not passed"}
                        </span>
                      </Badge>
                    ))}
                  </span>
                )}
              </span>
              <span className="min-w-0">
                {readOnly || data.cohorts.length === 0 ? (
                  <span className="text-muted-foreground">
                    {data.cohorts.find((one) => one.id === student.cohortId)
                      ?.name ?? "No cohort"}
                  </span>
                ) : (
                  <Select
                    value={student.cohortId ?? none}
                    disabled={move.isPending}
                    onValueChange={(value) =>
                      move.mutate({
                        student,
                        cohortId: value === none ? null : value,
                      })
                    }
                  >
                    <SelectTrigger
                      aria-label={`${student.name || student.email}'s cohort`}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {data.cohorts.map((one) => (
                        <SelectItem key={one.id} value={one.id}>
                          {one.name}
                        </SelectItem>
                      ))}
                      <SelectItem value={none}>No cohort</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              </span>
              <span className="grid gap-1">
                <span className="flex items-baseline justify-between gap-2 tabular-nums">
                  {student.completedAt ? (
                    <Badge variant="success">Completed</Badge>
                  ) : (
                    <span>
                      {student.done} of {data.lessons}
                    </span>
                  )}
                  <span className="text-(--fr-text-muted) text-[11px]">
                    Active {relativeTime(student.lastActiveAt)}
                  </span>
                </span>
                <span
                  className="h-1 overflow-hidden rounded-full bg-muted"
                  role="progressbar"
                  aria-label={`${student.name || student.email}'s progress`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={share}
                >
                  <span
                    className="block h-full rounded-full bg-tint"
                    style={{ width: `${share}%` }}
                  />
                </span>
              </span>
              {!readOnly && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="max-sm:hidden"
                  aria-label={`Remove ${student.name || student.email}`}
                  onClick={() => setRemoving(student)}
                >
                  <X />
                </Button>
              )}
              {!readOnly && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="justify-self-start sm:hidden"
                  onClick={() => setRemoving(student)}
                >
                  <X />
                  Remove
                </Button>
              )}
            </li>
          );
        })}
      </ol>
      {data.total > data.students.length && (
        <p className="text-muted-foreground">
          Showing the newest {data.students.length} of {data.total}. Search to
          find someone else.
        </p>
      )}
      <AlertDialog
        open={!!removing}
        onOpenChange={(open) => !open && setRemoving(null)}
      >
        <AlertDialogContent>
          <AlertDialogTitle>
            Take {removing?.name || removing?.email} off {course.title}?
          </AlertDialogTitle>
          <AlertDialogDescription>
            Their enrolment goes, and with it anything an admin's enrolment
            opened. Their progress is kept if they come back; if a plan or the
            course's access lets them in, they can enrol again.
            {removing?.certificate &&
              " Their certificate of completion is withdrawn too: its page and PDF stop working at that link. If they enrol again, they can ask for a new one, at a new link."}
          </AlertDialogDescription>
          <div className="flex justify-end gap-2.5">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (removing) remove.mutate(removing);
                setRemoving(null);
              }}
            >
              Remove
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
