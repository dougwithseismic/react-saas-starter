/*
 * Admin → Courses (PRD 99, part A): every course with its lessons, how
 * many people are enrolled and the share who finished, and how it opens.
 * A new course starts as a draft with one module; the sample course says
 * it's sample content and can be removed. Designs (`?tab=designs`, PRD
 * 156, part C2) lists the designs courses' pages are drawn with.
 */
import {
  type AdminCourseSummary,
  courseAccessSentence,
  courseLimits,
  coursePath,
  siteExportPaths,
} from "@repo/contracts";
import {
  Alert,
  Badge,
  Button,
  createDataTableColumnHelper,
  DataTable,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  Input,
  PrefixedInput,
  Segmented,
  SegmentedItem,
  toast,
  EmptyState as UiEmptyState,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { Download, FileUp, GraduationCap, ImageOff, Plus } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { QueryError } from "../../../components/query-state";
import { ApiError } from "../../../lib/auth-client";
import { queryClient } from "../../../lib/query-client";
import { ExportLink } from "../../admin/export-link";
import { ListToolbar } from "../../admin/list";
import { slugify } from "../../admin/pages";
import { DesignsTab } from "../../designs/designs-tab";
import { finalSlug, typedSlug, useReadOnly } from "../../store/admin/shared";
import { adminCourses, adminCoursesOptions } from "../queries";
import { courseDesignKind } from "./design-kind";

export function CourseStatusBadge({
  status,
}: {
  status: AdminCourseSummary["status"];
}) {
  return (
    <Badge variant={status === "published" ? "success" : "neutral"}>
      {status === "published" ? "Published" : "Draft"}
    </Badge>
  );
}

export const refreshCourses = () =>
  queryClient.invalidateQueries({ queryKey: ["admin", "courses"] });

function Cover({ src }: { src: string | null }) {
  return (
    <span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-md border border-(--fr-card-border) bg-muted">
      {src ? (
        <img
          src={src}
          alt=""
          className="size-full object-cover"
          loading="lazy"
        />
      ) : (
        <ImageOff className="size-3.5 text-(--fr-text-muted)" aria-hidden />
      )}
    </span>
  );
}

/** A new course: a title and an address. The rest is edited after. */
function NewCourseDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const ids = { title: useId(), slug: useId() };
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [error, setError] = useState<{
    field: "title" | "slug";
    message: string;
  } | null>(null);
  const create = useMutation({
    mutationFn: () =>
      adminCourses.create({ title: title.trim(), slug: finalSlug(slug) }),
    onSuccess: (course) => {
      void refreshCourses();
      onOpenChange(false);
      void navigate({
        to: "/admin/courses/$courseId",
        params: { courseId: course.id },
      });
    },
    onError: (failure) => {
      if (failure instanceof ApiError && failure.status === 409)
        setError({ field: "slug", message: failure.message });
      else if (failure instanceof ApiError && failure.status === 400)
        setError({
          field: /address/i.test(failure.message) ? "slug" : "title",
          message: failure.message,
        });
      else toast.error(failure.message);
    },
  });
  const reset = (next: boolean) => {
    if (!next) {
      setTitle("");
      setSlug("");
      setSlugEdited(false);
      setError(null);
    }
    onOpenChange(next);
  };
  return (
    <Dialog open={open} onOpenChange={reset}>
      <DialogContent>
        <form
          className="grid gap-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (!title.trim())
              return setError({ field: "title", message: "Enter a title" });
            if (!finalSlug(slug))
              return setError({ field: "slug", message: "Enter an address" });
            create.mutate();
          }}
        >
          <div className="grid gap-1">
            <DialogTitle>New course</DialogTitle>
            <DialogDescription>
              It starts as a draft with one module, so nobody sees it until you
              publish it. Add lessons next: each one is a page you write in the
              editor.
            </DialogDescription>
          </div>
          <Field
            label="Title"
            htmlFor={ids.title}
            error={error?.field === "title" ? error.message : null}
          >
            <Input
              id={ids.title}
              autoFocus
              maxLength={courseLimits.title}
              value={title}
              aria-invalid={error?.field === "title" || undefined}
              onChange={(event) => {
                setTitle(event.target.value);
                if (!slugEdited) setSlug(slugify(event.target.value));
                setError(null);
              }}
            />
          </Field>
          <Field
            label="Address"
            htmlFor={ids.slug}
            error={error?.field === "slug" ? error.message : null}
          >
            <PrefixedInput
              id={ids.slug}
              prefix="/courses/"
              maxLength={courseLimits.slug}
              value={slug}
              spellCheck={false}
              aria-invalid={error?.field === "slug" || undefined}
              onBlur={() => setSlug(finalSlug(slug))}
              onChange={(event) => {
                setSlug(typedSlug(event.target.value));
                setSlugEdited(true);
                setError(null);
              }}
            />
          </Field>
          <DialogFooter>
            <Button
              variant="secondary"
              type="button"
              onClick={() => reset(false)}
            >
              Cancel
            </Button>
            <Button type="submit" loading={create.isPending}>
              Create course
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EmptyState({
  onNew,
  readOnly,
}: {
  onNew: () => void;
  readOnly: boolean;
}) {
  return (
    <div className="mx-auto grid max-w-[440px] justify-items-center gap-3 px-5 py-16 text-center">
      <span className="grid size-10 place-content-center rounded-full bg-(--fr-input)">
        <GraduationCap className="size-4 text-(--fr-component)" />
      </span>
      <h2 className="font-[550] text-[14px] text-foreground">
        Teach a course on your site
      </h2>
      <p className="text-muted-foreground leading-[1.6]">
        A course is modules of lessons, and each lesson is a page you write in
        the editor, with video, forms and every block. Open it to anyone with an
        account, to your email list, or to a plan.
      </p>
      {!readOnly && (
        <Button onClick={onNew}>
          <Plus />
          New course
        </Button>
      )}
    </div>
  );
}

/** The Course and Course list pages, when the site lacks them. */
function CoursePagesAlert({
  pages,
}: {
  pages: { course: boolean; list: boolean };
}) {
  const readOnly = useReadOnly();
  const add = useMutation({
    mutationFn: adminCourses.addPages,
    onSuccess: (list) => {
      queryClient.setQueryData(adminCoursesOptions.queryKey, list);
      toast.success("Added the course pages");
    },
    onError: (error) => toast.error(error.message),
  });
  if (pages.course && pages.list) return null;
  const missing = [
    !pages.course && "Course",
    !pages.list && "Course list",
  ].filter(Boolean) as string[];
  return (
    <Alert
      tone="warning"
      title={`Your site has no ${missing.join(" or ")} page yet`}
      action={
        !readOnly && (
          <Button
            size="sm"
            loading={add.isPending}
            onClick={() => add.mutate()}
          >
            Add {missing.length === 1 ? "it" : "them"}
          </Button>
        )
      }
    >
      Every course is shown through the Course page, or a design made from it,
      and /courses lists them. Until they're there, those addresses answer “not
      found”.
    </Alert>
  );
}

const percent = (share: number) => `${Math.round(share * 100)}%`;
const courseCol = createDataTableColumnHelper<AdminCourseSummary>();

export default function AdminCoursesPage() {
  const navigate = useNavigate();
  const search = useSearch({ from: "/admin/courses" });
  const readOnly = useReadOnly();
  const [creating, setCreating] = useState(false);
  const query = useQuery(adminCoursesOptions);
  const data = query.data;
  const designs = search.tab === "designs";
  // Over the courses and over their designs: either needs the pages.
  const pagesAlert = data && (
    <div className="grid gap-3 empty:hidden">
      <CoursePagesAlert pages={data.pages} />
    </div>
  );
  const empty = data && data.courses.length === 0;
  const term = search.q?.toLowerCase() ?? "";
  const shown = useMemo(
    () =>
      (data?.courses ?? []).filter(
        (row) =>
          !term ||
          row.title.toLowerCase().includes(term) ||
          row.slug.includes(term),
      ),
    [data?.courses, term],
  );

  const columns = useMemo(
    () => [
      courseCol.accessor("title", {
        header: "Course",
        cell: ({ row }) => {
          const item = row.original;
          return (
            <span className="flex min-w-0 max-w-80 items-center gap-2.5">
              <Cover src={item.cover?.src ?? null} />
              <span className="grid min-w-0">
                <Link
                  to="/admin/courses/$courseId"
                  params={{ courseId: item.id }}
                  onClick={(event) => event.stopPropagation()}
                  className="truncate font-[550] text-foreground outline-none hover:underline focus-visible:underline"
                >
                  {item.title}
                </Link>
                <span className="truncate text-(--fr-text-muted) text-[11px]">
                  {coursePath(item.slug)}
                  {item.sample ? " · Sample content" : ""}
                </span>
              </span>
            </span>
          );
        },
      }),
      courseCol.accessor("status", {
        header: "Status",
        cell: (info) => <CourseStatusBadge status={info.getValue()} />,
      }),
      courseCol.accessor("lessons", {
        header: "Lessons",
        cell: ({ row }) => {
          const item = row.original;
          return (
            <span className="block whitespace-nowrap text-right tabular-nums">
              {item.published === item.lessons
                ? item.lessons
                : `${item.published} of ${item.lessons}`}
            </span>
          );
        },
      }),
      courseCol.accessor("enrolments", {
        header: "Enrolled",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {info.getValue()}
          </span>
        ),
      }),
      courseCol.accessor("completion", {
        header: "Completed",
        cell: ({ row }) => (
          <span className="block text-right tabular-nums">
            {row.original.enrolments ? percent(row.original.completion) : "—"}
          </span>
        ),
      }),
      courseCol.accessor((row) => courseAccessSentence(row.access), {
        id: "access",
        header: "Access",
        cell: (info) => (
          <span className="block max-w-60 truncate text-muted-foreground">
            {info.getValue()}
          </span>
        ),
      }),
    ],
    [],
  );

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ListToolbar
        title="Courses"
        total={data?.courses.length}
        titleOnPhones={false}
      >
        <Segmented
          type="single"
          aria-label="Show"
          value={designs ? "designs" : "courses"}
          className="w-auto shrink-0"
          onValueChange={(value) =>
            value &&
            void navigate({
              to: "/admin/courses",
              search: (prev) => ({
                ...prev,
                tab: value === "designs" ? "designs" : undefined,
              }),
              replace: true,
            })
          }
        >
          <SegmentedItem value="courses" className="px-2.5">
            Courses
          </SegmentedItem>
          <SegmentedItem value="designs" className="px-2.5">
            Designs
          </SegmentedItem>
        </Segmented>
        {/* Every course's students (PRD 134); off for the read-only demo. */}
        {!!data?.courses.length && !designs && (
          <ExportLink
            href={siteExportPaths.students}
            hint="A row per enrolment across every course, as CSV"
          >
            <Download />
            <span className="max-sm:sr-only">Export students</span>
          </ExportLink>
        )}
        {!readOnly && !designs && (
          <>
            <Button asChild variant="secondary" aria-label="Import courses">
              <Link to="/admin/courses/import">
                <FileUp />
                <span className="max-sm:hidden">Import</span>
              </Link>
            </Button>
            <Button onClick={() => setCreating(true)} aria-label="New course">
              <Plus />
              <span className="max-sm:hidden">New course</span>
            </Button>
          </>
        )}
      </ListToolbar>
      {designs ? (
        <>
          {pagesAlert && <div className="px-5 pt-4">{pagesAlert}</div>}
          <DesignsTab kind={courseDesignKind} />
        </>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto p-5 max-sm:p-3">
          <div className="grid gap-4">
            {pagesAlert}
            {query.isError ? (
              <QueryError error={query.error} retry={() => query.refetch()} />
            ) : empty ? (
              <EmptyState onNew={() => setCreating(true)} readOnly={readOnly} />
            ) : (
              <DataTable
                data={shown}
                columns={columns}
                getRowId={(row) => row.id}
                ariaLabel="Courses"
                pageSize={10}
                hideFooterWhenSinglePage
                loading={query.isPending}
                searchPlaceholder="Search courses…"
                searchLabel="Search courses"
                searchValue={search.q ?? ""}
                onSearchChange={(q) =>
                  void navigate({
                    to: "/admin/courses",
                    search: (prev) => ({ ...prev, q: q || undefined }),
                  })
                }
                onRowClick={(row) =>
                  void navigate({
                    to: "/admin/courses/$courseId",
                    params: { courseId: row.id },
                  })
                }
                emptyState={
                  <UiEmptyState
                    icon={<GraduationCap className="size-5" />}
                    title="No courses match."
                  />
                }
              />
            )}
          </div>
        </div>
      )}
      <NewCourseDialog open={creating} onOpenChange={setCreating} />
    </div>
  );
}
