/*
 * Admin → Courses → Import (PRD 99, part C2): a course, or its students,
 * from Kajabi or Teachable.
 *
 * The file is read in the browser and sent whole. Check is the dry run: it
 * says what importing would create, row by row, and writes nothing. Import
 * applies it; running the same file again adds only what's missing. A
 * large student file carries on in the background, and the report fills
 * in as it goes: every row skipped or failed, by line, and why. Imported
 * students get no email unless the owner ticks Invite.
 */
import {
  type CourseImport,
  type CourseImportCheck,
  type CourseImportCounts,
  type CourseImportInput,
  type CourseImportKind,
  type CourseImportPlatform,
  type CourseImportRow,
  courseImportLimits,
  courseImportPlatformNames,
  courseImportPlatforms,
  courseImportTooLarge,
} from "@repo/contracts";
import {
  Alert,
  Badge,
  Button,
  CheckboxField,
  createDataTableColumnHelper,
  DataTable,
  Field,
  Input,
  Progress,
  RadioCards,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsCard,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { ArrowLeft, BookOpen, FileUp, Users } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import { QueryError } from "../../../components/query-state";
import { queryClient } from "../../../lib/query-client";
import { useReadOnly } from "../../store/admin/shared";
import {
  adminCoursesOptions,
  courseImportOptions,
  courseImports,
  courseImportsOptions,
} from "../queries";
import { refreshCourses } from "./list";

const countWords: [keyof CourseImportCounts, string, string][] = [
  ["courses", "course", "courses"],
  ["modules", "module", "modules"],
  ["lessons", "lesson", "lessons"],
  ["accounts", "new account", "new accounts"],
  ["enrolments", "enrolment", "enrolments"],
  ["progress", "lesson done", "lessons done"],
  ["completed", "course finished", "courses finished"],
  ["invited", "invitation", "invitations"],
  ["unchanged", "already here", "already here"],
  ["skipped", "skipped", "skipped"],
  ["failed", "failed", "failed"],
];

/** "3 lessons · 1 skipped", only what's there. */
export function importCounts(counts: CourseImportCounts) {
  const parts = countWords
    .filter(([key]) => counts[key] > 0)
    .map(
      ([key, one, many]) => `${counts[key]} ${counts[key] === 1 ? one : many}`,
    );
  return parts.length ? parts.join(" · ") : "Nothing new";
}

const actionWords: Record<CourseImportRow["action"], string> = {
  create: "Adds",
  update: "Updates",
  unchanged: "Already here",
  skip: "Skipped",
  error: "Failed",
};
const actionTone: Record<
  CourseImportRow["action"],
  "success" | "neutral" | "warning" | "destructive" | "tint"
> = {
  create: "success",
  update: "tint",
  unchanged: "neutral",
  skip: "warning",
  error: "destructive",
};

const importRowCol = createDataTableColumnHelper<CourseImportRow>();

function Rows({ rows, label }: { rows: CourseImportRow[]; label: string }) {
  const columns = useMemo(
    () => [
      importRowCol.accessor("line", {
        header: "Line",
        cell: (info) => (
          <span className="text-muted-foreground tabular-nums">
            {info.getValue()}
          </span>
        ),
      }),
      importRowCol.accessor("label", {
        header: "Row",
        cell: ({ row }) => (
          <div className="min-w-0 max-w-64">
            <span className="block truncate font-[550] text-foreground">
              {row.original.label}
            </span>
            {row.original.detail && (
              <span className="block truncate text-[11px] text-muted-foreground sm:hidden">
                {row.original.detail}
              </span>
            )}
          </div>
        ),
      }),
      importRowCol.accessor("action", {
        header: "What happens",
        cell: (info) => (
          <Badge variant={actionTone[info.getValue()]}>
            {actionWords[info.getValue()]}
          </Badge>
        ),
      }),
      importRowCol.accessor("detail", {
        header: "Detail",
        cell: (info) => (
          <span
            className="block max-w-80 truncate text-muted-foreground"
            title={info.getValue()}
          >
            {info.getValue()}
          </span>
        ),
      }),
    ],
    [],
  );

  if (!rows.length) return null;
  return (
    <DataTable
      data={rows}
      columns={columns}
      getRowId={(row, index) => `${row.line}-${row.label}-${index}`}
      ariaLabel={label}
      pageSize={10}
      hideFooterWhenSinglePage
      dense
    />
  );
}

/** Rows skipped or imported with a note, by line, and how many more there are. */
function Problems({ rows, more }: { rows: CourseImportRow[]; more: number }) {
  if (!rows.length) return null;
  return (
    <>
      <h3 className="font-[550] text-foreground">
        Rows to look at ({rows.length + more})
      </h3>
      <Rows rows={rows} label="Rows to look at" />
      {more > 0 && (
        <p className="text-muted-foreground text-[11px]">And {more} more.</p>
      )}
    </>
  );
}

function CheckResult({ check }: { check: CourseImportCheck }) {
  const problems = check.problems.map((problem) => ({
    line: problem.line,
    label: `Line ${problem.line}`,
    action: problem.skipped ? ("skip" as const) : ("update" as const),
    detail: problem.message,
  }));
  return (
    <SettingsCard
      title="What importing would do"
      description={`${check.rows} ${check.rows === 1 ? "row" : "rows"} read. Nothing has been written yet.`}
    >
      <p className="font-[550] text-foreground" data-testid="import-summary">
        {importCounts(check.counts)}
      </p>
      {check.kind === "course" &&
        check.courses.map((course) => (
          <p key={course.title} className="text-muted-foreground">
            {course.title}: {course.modules}{" "}
            {course.modules === 1 ? "module" : "modules"}, {course.lessons}{" "}
            {course.lessons === 1 ? "lesson" : "lessons"}
            {course.courseId
              ? " (imported before: only new lessons are added)"
              : ""}
          </p>
        ))}
      {check.queued && (
        <p className="text-muted-foreground">
          A large file: importing carries on in the background, and this page
          shows how far it's got.
        </p>
      )}
      <Rows rows={check.sample} label="The first rows" />
      {check.rows > check.sample.length && check.sample.length > 0 && (
        <p className="text-muted-foreground text-[11px]">
          The first {check.sample.length} rows of {check.rows}.
        </p>
      )}
      <Problems rows={problems} more={check.moreProblems} />
    </SettingsCard>
  );
}

function Report({ id }: { id: string }) {
  const query = useQuery(courseImportOptions(id));
  const report = query.data;
  const running = report?.status === "queued" || report?.status === "running";
  useEffect(() => {
    if (report && !running) {
      void refreshCourses();
      void queryClient.invalidateQueries({
        queryKey: courseImportsOptions.queryKey,
      });
    }
  }, [report, running]);
  if (query.isError)
    return <QueryError error={query.error} retry={() => query.refetch()} />;
  if (!report) return null;
  return (
    <SettingsCard
      title={
        running
          ? "Importing…"
          : report.status === "failed"
            ? "The import stopped"
            : "Imported"
      }
    >
      <div aria-live="polite" className="grid gap-2">
        <p className="font-[550] text-foreground" data-testid="import-report">
          {importCounts(report.counts)}
        </p>
        {running && (
          <>
            <Progress
              label="Rows imported"
              value={report.total ? (report.done / report.total) * 100 : 0}
            />
            <p className="text-muted-foreground text-[11px]">
              {report.done} of {report.total} rows. You can leave this page: it
              carries on.
            </p>
          </>
        )}
      </div>
      {report.courseId && !running && (
        <p>
          <Link
            to="/admin/courses/$courseId"
            params={{ courseId: report.courseId }}
            search={report.kind === "students" ? { tab: "students" } : {}}
            className="font-[550] text-tint underline-offset-2 hover:underline"
          >
            Open {report.courseTitle ?? "the course"}
          </Link>
          {report.kind === "course" &&
            report.counts.courses > 0 &&
            " (a draft: publish it when its lessons look right)"}
        </p>
      )}
      <Problems rows={report.problems} more={report.moreProblems} />
    </SettingsCard>
  );
}

type CourseImportHistoryRow = Omit<CourseImport, "problems" | "moreProblems">;
const historyCol = createDataTableColumnHelper<CourseImportHistoryRow>();

function History() {
  const query = useQuery(courseImportsOptions);
  const imports = query.data?.imports ?? [];

  const columns = useMemo(
    () => [
      historyCol.accessor("createdAt", {
        header: "When",
        cell: (info) => (
          <span className="whitespace-nowrap text-muted-foreground tabular-nums">
            {new Date(info.getValue()).toLocaleString()}
          </span>
        ),
      }),
      historyCol.accessor(
        (row) =>
          `${courseImportPlatformNames[row.platform]} ${row.kind === "course" ? "course" : "students"}${row.courseTitle ? `: ${row.courseTitle}` : ""}`,
        {
          id: "what",
          header: "What",
          cell: ({ row }) => {
            const item = row.original;
            return (
              <span className="flex min-w-0 max-w-72 items-center gap-1.5">
                <span className="truncate font-[550] text-foreground">
                  {courseImportPlatformNames[item.platform]}{" "}
                  {item.kind === "course" ? "course" : "students"}
                  {item.courseTitle ? `: ${item.courseTitle}` : ""}
                </span>
                {item.status !== "done" && (
                  <Badge variant="neutral">{item.status}</Badge>
                )}
              </span>
            );
          },
        },
      ),
      historyCol.accessor((row) => importCounts(row.counts), {
        id: "result",
        header: "Result",
        cell: (info) => (
          <span className="block max-w-72 truncate text-muted-foreground">
            {info.getValue()}
          </span>
        ),
      }),
    ],
    [],
  );

  if (!imports.length) return null;
  return (
    <SettingsCard title="Earlier imports">
      <DataTable
        data={imports}
        columns={columns}
        getRowId={(row) => row.id}
        ariaLabel="Earlier imports"
        pageSize={10}
        hideFooterWhenSinglePage
        dense
      />
    </SettingsCard>
  );
}

const exportHints: Record<
  CourseImportPlatform,
  Record<CourseImportKind, string>
> = {
  kajabi: {
    course:
      "A CSV of the product's posts (Product, Category, Post title, Post body, Video URL), or paste the lessons' video links, one per line.",
    students:
      "People → Export, or the product's progress export (Name, Email, Products, Completion).",
  },
  teachable: {
    course:
      "A CSV of the course's lectures (Course, Section, Lecture, Video URL), or paste the lessons' video links, one per line.",
    students:
      "Users → Export, or the course's progress report (Name, Email, Course, Percent complete).",
  },
};

export default function AdminCourseImportPage() {
  const search = useSearch({ from: "/admin/courses/import" });
  const navigate = useNavigate({ from: "/admin/courses/import" });
  const readOnly = useReadOnly();
  const platform = search.platform ?? "kajabi";
  const kind = search.kind ?? "course";
  const ids = {
    file: useId(),
    title: useId(),
    course: useId(),
    paste: useId(),
  };
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [courseId, setCourseId] = useState("");
  const [match, setMatch] = useState("");
  const [invite, setInvite] = useState(false);
  const [check, setCheck] = useState<CourseImportCheck | null>(null);
  const [importId, setImportId] = useState<string | null>(null);
  const courses = useQuery({
    ...adminCoursesOptions,
    enabled: kind === "students",
  });

  // A new platform, kind or file starts the dry run again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: these reset it
  useEffect(() => {
    setCheck(null);
    setImportId(null);
  }, [platform, kind, text, courseId, match, invite, title]);

  const input = (): CourseImportInput => ({
    platform,
    kind,
    file: text,
    ...(title.trim() ? { title: title.trim() } : {}),
    ...(kind === "students" ? { courseId, invite } : { invite: false }),
    ...(kind === "students" && match ? { match } : {}),
  });
  const checking = useMutation({
    mutationFn: () => courseImports.check(input()),
    onSuccess: setCheck,
    onError: (error) => toast.error(error.message),
  });
  const applying = useMutation({
    mutationFn: () => courseImports.apply(input()),
    onSuccess: (done) => {
      queryClient.setQueryData(courseImportOptions(done.id).queryKey, done);
      setImportId(done.id);
      setCheck(null);
      toast.success(
        done.status === "done"
          ? "Imported"
          : "Importing: it carries on in the background",
      );
    },
    onError: (error) => toast.error(error.message),
  });

  async function readFile(file: File | undefined) {
    if (!file) return;
    if (file.size > courseImportLimits.bytes) {
      toast.error(courseImportTooLarge);
      return;
    }
    setFileName(file.name);
    setText(await file.text());
  }

  const ready = text.trim() && (kind === "course" || courseId);
  const names = check?.courseNames ?? [];
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-12.75 shrink-0 items-center gap-2 border-border border-b px-2.5">
        <Button asChild variant="ghost" size="icon" aria-label="All courses">
          <Link to="/admin/courses">
            <ArrowLeft />
          </Link>
        </Button>
        <h1 className="truncate font-[550] text-[12px] text-foreground">
          Import from Kajabi or Teachable
        </h1>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid w-full max-w-215 gap-6 px-5 pt-6 pb-10">
          {readOnly && (
            <Alert tone="info" title="Importing is for the site's admins">
              The demo can look around, but importing writes courses and
              accounts, so it's off here.
            </Alert>
          )}
          <SettingsCard title="From">
            <RadioCards
              aria-label="Platform"
              value={platform}
              onValueChange={(value) =>
                void navigate({
                  search: (prev) => ({
                    ...prev,
                    platform: value as CourseImportPlatform,
                  }),
                  replace: true,
                })
              }
              options={courseImportPlatforms.map((value) => ({
                value,
                label: courseImportPlatformNames[value],
              }))}
            />
            <RadioCards
              aria-label="What to import"
              value={kind}
              onValueChange={(value) =>
                void navigate({
                  search: (prev) => ({
                    ...prev,
                    kind: value as CourseImportKind,
                  }),
                  replace: true,
                })
              }
              options={[
                {
                  value: "course",
                  label: "A course",
                  description:
                    "Its modules and lessons, with their videos and text. It arrives as a draft.",
                  icon: <BookOpen />,
                },
                {
                  value: "students",
                  label: "Students",
                  description:
                    "Their accounts, their place in a course and the lessons they'd finished.",
                  icon: <Users />,
                },
              ]}
            />
          </SettingsCard>

          <SettingsCard
            title="The file"
            description={exportHints[platform][kind]}
          >
            <Field
              label="Export file (CSV)"
              htmlFor={ids.file}
              hint={
                fileName
                  ? `Read ${fileName}.`
                  : `Up to ${courseImportLimits.bytes / 1024 / 1024} MB.`
              }
            >
              <label
                htmlFor={ids.file}
                className="flex cursor-pointer items-center gap-2 rounded-lg border border-(--fr-card-border) border-dashed px-3 py-2.5 text-muted-foreground hover:border-(--fr-text-muted)"
              >
                <FileUp className="size-4 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {fileName ?? "Choose a CSV file"}
                </span>
                <input
                  id={ids.file}
                  type="file"
                  accept=".csv,.tsv,.txt,text/csv,text/plain"
                  className="sr-only"
                  onChange={(event) =>
                    void readFile(event.currentTarget.files?.[0])
                  }
                />
              </label>
            </Field>
            {kind === "course" && (
              <>
                <Field
                  label="Or paste video links"
                  htmlFor={ids.paste}
                  hint="One per line: each becomes a lesson."
                  optional
                >
                  <Textarea
                    id={ids.paste}
                    rows={4}
                    value={fileName ? "" : text}
                    disabled={!!fileName}
                    placeholder="https://vimeo.com/123456789"
                    onChange={(event) => setText(event.currentTarget.value)}
                  />
                </Field>
                <Field
                  label="Course title"
                  htmlFor={ids.title}
                  hint="For a list of links, or a file without a course column."
                  optional
                >
                  <Input
                    id={ids.title}
                    value={title}
                    maxLength={120}
                    onChange={(event) => setTitle(event.currentTarget.value)}
                  />
                </Field>
              </>
            )}
            {kind === "students" && (
              <>
                <Field label="Enrol them in" htmlFor={ids.course}>
                  <Select value={courseId} onValueChange={setCourseId}>
                    <SelectTrigger id={ids.course}>
                      <SelectValue placeholder="Choose a course" />
                    </SelectTrigger>
                    <SelectContent>
                      {(courses.data?.courses ?? []).map((course) => (
                        <SelectItem key={course.id} value={course.id}>
                          {course.title}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                {names.length > 1 && (
                  <Field
                    label="Only the people in"
                    hint="The file lists several courses: pick the one that's this course."
                  >
                    <Select value={match} onValueChange={setMatch}>
                      <SelectTrigger aria-label="Course in the file">
                        <SelectValue placeholder="Everyone in the file" />
                      </SelectTrigger>
                      <SelectContent>
                        {names.map((name) => (
                          <SelectItem key={name} value={name}>
                            {name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                )}
                <CheckboxField
                  checked={invite}
                  disabled={check ? !check.invitesReady : false}
                  onCheckedChange={(on) => setInvite(on === true)}
                  label="Invite them by email"
                  description={
                    check && !check.invitesReady
                      ? "Email isn't set up on the server, so no invitations can go. Admin → Setup says what to add."
                      : "Off by default: nobody imported hears from you unless you tick this. Each gets one email saying their place moved here, with a sign-in link. Unsubscribed and bounced addresses get nothing."
                  }
                />
              </>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                variant={check ? "secondary" : "primary"}
                disabled={!ready || readOnly}
                loading={checking.isPending}
                onClick={() => checking.mutate()}
              >
                Check
              </Button>
              <Button
                disabled={!check || readOnly}
                loading={applying.isPending}
                onClick={() => applying.mutate()}
              >
                Import
              </Button>
            </div>
          </SettingsCard>

          {checking.error && !check && (
            <Alert tone="warning" title="That file can't be imported">
              {checking.error.message}
            </Alert>
          )}
          {check && <CheckResult check={check} />}
          {importId && <Report id={importId} />}
          <History />
        </div>
      </div>
    </div>
  );
}
