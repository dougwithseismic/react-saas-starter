/*
 * A form's inbox (PRD 73): answers newest first, one column per question,
 * filtered by Inbox, Starred, New, Archived and Spam, searched across every
 * answer, and worked from the keyboard: j and k move, x picks, s stars, e
 * archives, u marks unread. The drawer shows every answer, where it was
 * sent (PRD 74) and where the visitor came from.
 */
import {
  type FormDetail,
  type FormField,
  formatFormValue,
  type Submission,
  type SubmissionBulk,
  type SubmissionList,
  type SubmissionListQuery,
  type SubmissionWrite,
} from "@repo/contracts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
  Checkbox,
  cn,
  Kbd,
  SearchField,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tooltip,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import {
  Archive,
  ArchiveRestore,
  ChevronDown,
  ChevronUp,
  Download,
  Inbox,
  Mail,
  MailOpen,
  Pencil,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { shortcutsWait } from "../../../lib/layers";
import { relativeTime } from "../../account/shared";
import { EmptyRow, Inspector, Pager } from "../../admin/list";
import { overlaysOptions } from "../../admin/queries";
import { isTyping } from "../../editor/autosave";
import { count } from "../../experiments/queries";
import {
  addSubmission,
  bulkSubmissions,
  editSubmission,
  exportUrl,
  formOptions,
  formsQueryKey,
  submissionOptions,
  submissionsOptions,
} from "../api";
import {
  type SubmissionFilter,
  submissionFilters,
  submissionRanges,
} from "../search";
import { AnswerEditor, editableAnswers } from "./answer-editor";
import { FileAnswers } from "./file-answers";
import { SentTo } from "./sent-to";

const filterLabels: Record<SubmissionFilter, string> = {
  inbox: "Inbox",
  starred: "Starred",
  new: "New",
  archived: "Archived",
  spam: "Spam",
  all: "All",
};

const dateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

const sinceDay = (days: string | undefined) => {
  if (!days) return undefined;
  const date = new Date(Date.now() - Number(days) * 86_400_000);
  return date.toISOString().slice(0, 10);
};

/**
 * Where an answer came from, in a word: the visit's campaign source or the
 * site that sent it, else the first visit's. Visit tags are `source`, first
 * touch keeps the `utm_` names. A form in an overlay adds the overlay's name
 * (PRD 79, part C).
 */
function sourceOf(submission: Submission) {
  const { utm, referrer, firstTouch, overlay } = submission.context;
  const source =
    utm.source ??
    referrer ??
    firstTouch?.utm.utm_source ??
    firstTouch?.referrer ??
    "Direct";
  return overlay ? `${source} · ${overlay.title}` : source;
}

const answerText = (field: FormField, submission: Submission) =>
  formatFormValue(field, submission.answers[field.key]);

function useBulk(formId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: SubmissionBulk) => bulkSubmissions(formId, input),
    onSuccess: ({ updated }, { action }) => {
      const words: Partial<Record<SubmissionBulk["action"], string>> = {
        archive: "archived",
        spam: "moved to Spam",
        restore: "back in the inbox",
        delete: "deleted",
      };
      if (words[action])
        toast.success(
          `${count(updated)} ${updated === 1 ? "submission" : "submissions"} ${words[action]}`,
        );
      void queryClient.invalidateQueries({
        queryKey: [...formsQueryKey, formId],
      });
      void queryClient.invalidateQueries({
        queryKey: formsQueryKey,
        exact: true,
      });
    },
    onError: (error) => toast.error(error.message),
  });
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5 px-2.5 py-1.5">
      <span className="text-label">{label}</span>
      <span className="whitespace-pre-wrap break-words text-foreground leading-[1.5]">
        {children}
      </span>
    </div>
  );
}

function Detail({
  form,
  id,
  fields,
  onClose,
  onMove,
  canMove,
}: {
  form: FormDetail;
  id: string;
  fields: FormField[];
  onClose: () => void;
  onMove: (direction: -1 | 1) => void;
  canMove: { up: boolean; down: boolean };
}) {
  const queryClient = useQueryClient();
  const query = useQuery(submissionOptions(form.id, id));
  const bulk = useBulk(form.id);
  const [deleting, setDeleting] = useState(false);
  const [editing, setEditing] = useState(false);
  const submission = query.data;
  const edit = useMutation({
    mutationFn: (answers: SubmissionWrite["answers"]) =>
      editSubmission(form.id, id, { answers }),
    onSuccess: (changed) => {
      toast.success("Answers saved.");
      queryClient.setQueryData(
        submissionOptions(form.id, id).queryKey,
        changed,
      );
      void queryClient.invalidateQueries({
        queryKey: [...formsQueryKey, form.id],
        predicate: (query) => !query.queryKey.includes(id),
      });
      setEditing(false);
    },
  });
  // Opening a new one marks it read on the server, so the list and the
  // new counts catch up: the inbox pages, the form's header and the forms
  // list, not results or other answers.
  const caughtUp = useRef<string | null>(null);
  // Read from the list before this drawer's fetch marks it read.
  const [wasNew] = useState(() =>
    queryClient
      .getQueriesData<SubmissionList>({
        queryKey: [...formsQueryKey, form.id, "submissions"],
      })
      .some(([, data]) =>
        data?.submissions.some((row) => row.id === id && row.status === "new"),
      ),
  );
  useEffect(() => {
    if (!submission || caughtUp.current === submission.id) return;
    caughtUp.current = submission.id;
    if (!wasNew) return;
    void queryClient.invalidateQueries({
      queryKey: [...formsQueryKey, form.id, "submissions"],
    });
    void queryClient.invalidateQueries({
      queryKey: formOptions(form.id).queryKey,
      exact: true,
    });
    void queryClient.invalidateQueries({
      queryKey: formsQueryKey,
      exact: true,
    });
  }, [submission, form.id, queryClient, wasNew]);
  const act = (action: SubmissionBulk["action"]) =>
    bulk.mutate(
      { ids: [id], action },
      {
        onSuccess: () => {
          void queryClient.invalidateQueries({
            queryKey: submissionOptions(form.id, id).queryKey,
          });
          if (action === "delete") onClose();
        },
      },
    );
  const context = submission?.context;
  const utm = Object.entries(context?.utm ?? {});
  const clicks = Object.entries(context?.clickIds ?? {});
  const title =
    submission?.email ??
    (submission && fields[0]
      ? answerText(fields[0], submission)
      : "Submission");
  return (
    <Inspector title={title || "Submission"} onClose={onClose}>
      <div className="flex items-center gap-0.5 border-border border-b pb-2.5">
        <Tooltip content="Previous (k)">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Previous"
            disabled={!canMove.up}
            onClick={() => onMove(-1)}
          >
            <ChevronUp />
          </Button>
        </Tooltip>
        <Tooltip content="Next (j)">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Next"
            disabled={!canMove.down}
            onClick={() => onMove(1)}
          >
            <ChevronDown />
          </Button>
        </Tooltip>
        <span className="flex-1" />
        {submission && (
          <>
            {!editing && fields.length > 0 && (
              <Tooltip content="Edit answers">
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Edit answers"
                  onClick={() => {
                    edit.reset();
                    setEditing(true);
                  }}
                >
                  <Pencil />
                </Button>
              </Tooltip>
            )}
            <Tooltip content={submission.starred ? "Unstar (s)" : "Star (s)"}>
              <Button
                variant="ghost"
                size="icon"
                aria-label={submission.starred ? "Unstar" : "Star"}
                aria-pressed={submission.starred}
                onClick={() => act(submission.starred ? "unstar" : "star")}
              >
                <Star
                  className={cn(
                    submission.starred &&
                      "fill-(--fr-warning) text-(--fr-warning)",
                  )}
                />
              </Button>
            </Tooltip>
            <Tooltip content="Mark unread (u)">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Mark unread"
                onClick={() => act("new")}
              >
                <Mail />
              </Button>
            </Tooltip>
            {submission.status === "archived" ||
            submission.status === "spam" ? (
              <Tooltip content="Back to the inbox">
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Back to the inbox"
                  onClick={() => act("restore")}
                >
                  {submission.status === "spam" ? (
                    <ShieldCheck />
                  ) : (
                    <ArchiveRestore />
                  )}
                </Button>
              </Tooltip>
            ) : (
              <>
                <Tooltip content="Archive (e)">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Archive"
                    onClick={() => act("archive")}
                  >
                    <Archive />
                  </Button>
                </Tooltip>
                <Tooltip content="Spam">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Mark as spam"
                    onClick={() => act("spam")}
                  >
                    <ShieldAlert />
                  </Button>
                </Tooltip>
              </>
            )}
            <Tooltip content="Delete">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Delete"
                onClick={() => setDeleting(true)}
              >
                <Trash2 />
              </Button>
            </Tooltip>
          </>
        )}
      </div>
      {query.isPending ? (
        <div className="p-2.5">
          <Loading />
        </div>
      ) : query.isError || !submission || !context ? (
        <div className="p-2.5">
          <QueryError
            error={query.error ?? new Error("That submission is gone.")}
            retry={() => query.refetch()}
          />
        </div>
      ) : (
        <div className="grid pb-6">
          {submission.status === "spam" && (
            <p className="mx-2.5 mt-2.5 rounded-md bg-(--fr-warning)/10 px-2.5 py-2 text-(--fr-warning)">
              Filed as spam
              {context.spamReason
                ? `: ${context.spamReason.toLowerCase()}`
                : ""}
              .
            </p>
          )}
          {editing ? (
            <AnswerEditor
              fields={fields}
              initial={editableAnswers(fields, submission)}
              saveLabel="Save answers"
              saving={edit.isPending}
              error={edit.error?.message}
              onSave={(answers) => edit.mutate(answers)}
              onCancel={() => setEditing(false)}
            />
          ) : (
            <div className="py-1.5">
              <Row label="Received">{dateTime(submission.createdAt)}</Row>
              {fields.map((field) => {
                const text = answerText(field, submission);
                return (
                  <Row key={field.key} label={field.label || field.key}>
                    {field.type === "file" ? (
                      <FileAnswers
                        formId={form.id}
                        value={submission.answers[field.key]}
                      />
                    ) : text ? (
                      field.type === "email" ? (
                        <a
                          className="text-tint hover:underline"
                          href={`mailto:${text}`}
                        >
                          {text}
                        </a>
                      ) : (
                        text
                      )
                    ) : (
                      <span className="text-(--fr-text-muted)">—</span>
                    )}
                  </Row>
                );
              })}
              {context.editedBy && (
                <Row label="Edited">
                  {`${context.editedBy.name} · ${dateTime(context.editedBy.at)}`}
                </Row>
              )}
            </div>
          )}
          {!editing && <SentTo formId={form.id} submission={submission} />}
          <h3 className="border-border border-t px-2.5 pt-3 pb-1 font-[550] text-foreground">
            Where they came from
          </h3>
          {context.addedBy && (
            <Row label="Added by">{`${context.addedBy.name}, by hand`}</Row>
          )}
          {context.page && (
            <Row label="Page">
              {context.title ? `${context.title} · ` : ""}
              {context.page}
            </Row>
          )}
          {context.overlay && (
            <Row label="Overlay">{context.overlay.title}</Row>
          )}
          {!context.addedBy && (
            <Row label="Arrived from">
              {context.referrer ?? "Direct or unknown"}
            </Row>
          )}
          {utm.length > 0 && (
            <Row label="Campaign">
              {utm
                .map(([key, value]) => `${key.replace("utm_", "")}: ${value}`)
                .join("\n")}
            </Row>
          )}
          {clicks.length > 0 && (
            <Row label="Ad click">
              {clicks.map(([key, value]) => `${key}: ${value}`).join("\n")}
            </Row>
          )}
          {context.firstTouch && (
            <Row label="First visit">
              {`${context.firstTouch.landingPath} · ${dateTime(context.firstTouch.firstSeenAt)}`}
              {context.firstTouch.referrer
                ? `\nfrom ${context.firstTouch.referrer}`
                : ""}
              {Object.entries(context.firstTouch.utm).length
                ? `\n${Object.entries(context.firstTouch.utm)
                    .map(
                      ([key, value]) => `${key.replace("utm_", "")}: ${value}`,
                    )
                    .join(", ")}`
                : ""}
            </Row>
          )}
          {context.variants.length > 0 && (
            <Row label="Tests">
              {context.variants
                .map((item) => `${item.experiment}: ${item.variant}`)
                .join("\n")}
            </Row>
          )}
          {!context.addedBy && (
            <Row label="Device">
              {[
                context.device &&
                  context.device[0]?.toUpperCase() + context.device.slice(1),
                context.country,
                context.locale,
              ]
                .filter(Boolean)
                .join(" · ") || "—"}
            </Row>
          )}
          {context.userEmail && (
            <Row label="Signed in as">{context.userEmail}</Row>
          )}
        </div>
      )}
      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent>
          <AlertDialogTitle>Delete this submission?</AlertDialogTitle>
          <AlertDialogDescription>
            Its answers are removed for good. This can't be undone.
          </AlertDialogDescription>
          <div className="flex justify-end gap-2.5">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => act("delete")}>
              Delete
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </Inspector>
  );
}

/** A submission an admin types in, from a call or an email. */
function NewSubmission({
  form,
  fields,
  onClose,
  onAdded,
}: {
  form: FormDetail;
  fields: FormField[];
  onClose: () => void;
  onAdded: (submission: Submission) => void;
}) {
  const queryClient = useQueryClient();
  const add = useMutation({
    mutationFn: (answers: SubmissionWrite["answers"]) =>
      addSubmission(form.id, { answers }),
    onSuccess: (created) => {
      toast.success("Added to the inbox.");
      queryClient.setQueryData(
        submissionOptions(form.id, created.id).queryKey,
        created,
      );
      void queryClient.invalidateQueries({
        queryKey: [...formsQueryKey, form.id],
      });
      void queryClient.invalidateQueries({
        queryKey: formsQueryKey,
        exact: true,
      });
      onAdded(created);
    },
  });
  return (
    <Inspector title="Add a submission" onClose={onClose}>
      <p className="px-2.5 pt-1 text-muted-foreground leading-[1.6]">
        For a lead from a call or an email. Fill in what you have: nothing is
        required. It isn't counted in Results.
      </p>
      <AnswerEditor
        fields={fields}
        initial={editableAnswers(fields)}
        saveLabel="Add submission"
        saving={add.isPending}
        error={add.error?.message}
        onSave={(answers) => add.mutate(answers)}
        onCancel={onClose}
      />
    </Inspector>
  );
}

export function Submissions({ form }: { form: FormDetail }) {
  const search = useSearch({ from: "/admin/forms/$formId" });
  const navigate = useNavigate({ from: "/admin/forms/$formId" });
  const filter = search.status ?? "inbox";
  const query: SubmissionListQuery = {
    status: filter,
    q: search.q,
    page: search.page ?? 1,
    pageSize: 50,
    from: sinceDay(search.range),
    overlay: search.overlay,
  };
  const list = useQuery(submissionsOptions(form.id, query));
  // Answers from one overlay (PRD 88, part C), named by its title.
  const overlays = useQuery({ ...overlaysOptions, enabled: !!search.overlay });
  const fromOverlay = search.overlay
    ? (overlays.data?.overlays.find((item) => item.id === search.overlay)
        ?.title ?? "one overlay")
    : null;
  const bulk = useBulk(form.id);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [adding, setAdding] = useState(false);
  const [term, setTerm] = useState(search.q ?? "");
  const searchBox = useRef<HTMLInputElement>(null);
  const rows = list.data?.submissions ?? [];
  // The server sends every answer field, hidden ones too: what the drawer
  // shows and edits. The table leaves hidden ones out.
  const editable = list.data?.fields ?? [];
  const columns = editable.filter((field) => field.type !== "hidden");
  const shown = columns.slice(0, 3);
  const counts = list.data?.counts ?? {};
  const setSearch = (change: Partial<typeof search>) =>
    void navigate({
      search: (prev) => ({ ...prev, ...change }),
      replace: true,
    });
  const open = (id: string | undefined) => setSearch({ open: id });

  useEffect(() => setTerm(search.q ?? ""), [search.q]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: setSearch is new each render; the wait restarts only when the words change
  useEffect(() => {
    if (term === (search.q ?? "")) return;
    const timer = setTimeout(
      () => setSearch({ q: term.trim() || undefined, page: undefined }),
      250,
    );
    return () => clearTimeout(timer);
  }, [term, search.q]);
  // A new filter or page starts with nothing picked.
  const listKey = JSON.stringify(query);
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset on a new list
  useEffect(() => setChecked(new Set()), [listKey]);

  const index = rows.findIndex((row) => row.id === search.open);
  const move = (direction: -1 | 1) => {
    const next = rows[index + direction] ?? (index < 0 ? rows[0] : undefined);
    if (next) {
      open(next.id);
      requestAnimationFrame(() =>
        document
          .querySelector(`[data-row="${CSS.escape(next.id)}"]`)
          ?.scrollIntoView({ block: "nearest" }),
      );
    }
  };
  const run = (action: SubmissionBulk["action"], ids: string[]) => {
    if (ids.length)
      bulk.mutate({ ids, action }, { onSuccess: () => setChecked(new Set()) });
  };

  // j/k move, x picks, s stars, e archives, u marks unread, / searches.
  // Not while a layer other than the drawer is on top, a confirm, menu or
  // select is open, or focus is in one (lib/layers.ts): j under "Delete
  // this submission?" would move the drawer it deletes from. The form's
  // page sits outside the app shell, so its navigation can't be one today,
  // but anything that opens a layer over the inbox stops them.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (shortcutsWait(event, "details")) return;
      const target = event.target as HTMLElement | null;
      if (isTyping(target) || target?.closest("[data-answers-editor]")) return;
      const current = rows[index];
      switch (event.key) {
        case "j":
          return move(1);
        case "k":
          return move(-1);
        case "/":
          event.preventDefault();
          return searchBox.current?.focus();
        case "x":
          if (!current) return;
          return setChecked((prev) => {
            const next = new Set(prev);
            if (next.has(current.id)) next.delete(current.id);
            else next.add(current.id);
            return next;
          });
        case "s":
          if (current) run(current.starred ? "unstar" : "star", [current.id]);
          return;
        case "e":
          if (current) {
            run(filter === "archived" ? "restore" : "archive", [current.id]);
            move(1);
          }
          return;
        case "u":
          if (current) run("new", [current.id]);
          return;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const ids = [...checked];
  const allChecked =
    rows.length > 0 && rows.every((row) => checked.has(row.id));
  const spamView = filter === "spam";
  const archivedView = filter === "archived";

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex min-h-12.75 shrink-0 flex-wrap items-center gap-2 border-border border-b px-2.5 py-2">
          {ids.length ? (
            <>
              <span className="pl-1.5 font-[550] text-foreground">
                {count(ids.length)} selected
              </span>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => run("read", ids)}
              >
                <MailOpen />
                Mark read
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => run("new", ids)}
              >
                <Mail />
                Mark unread
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => run("star", ids)}
              >
                <Star />
                Star
              </Button>
              {spamView || archivedView ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => run("restore", ids)}
                >
                  {spamView ? <ShieldCheck /> : <ArchiveRestore />}
                  {spamView ? "Not spam" : "Back to inbox"}
                </Button>
              ) : (
                <>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => run("archive", ids)}
                  >
                    <Archive />
                    Archive
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => run("spam", ids)}
                  >
                    <ShieldAlert />
                    Spam
                  </Button>
                </>
              )}
              <Button
                variant="danger"
                size="sm"
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 />
                Delete
              </Button>
              <span className="flex-1" />
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setChecked(new Set())}
              >
                Clear
              </Button>
            </>
          ) : (
            <>
              <Segmented
                type="single"
                aria-label="Show"
                value={filter}
                className="w-auto max-w-full overflow-x-auto whitespace-nowrap"
                onValueChange={(value) =>
                  value &&
                  setSearch({
                    status:
                      value === "inbox"
                        ? undefined
                        : (value as SubmissionFilter),
                    page: undefined,
                    open: undefined,
                  })
                }
              >
                {submissionFilters.map((item) => (
                  <SegmentedItem
                    key={item}
                    value={item}
                    className="shrink-0 px-2.5"
                  >
                    {filterLabels[item]}
                    {counts[item] !== undefined && item !== "all" && (
                      <span className="text-(--fr-text-muted) tabular-nums">
                        {count(counts[item] ?? 0)}
                      </span>
                    )}
                  </SegmentedItem>
                ))}
              </Segmented>
              <span className="flex-1" />
              {fromOverlay && (
                <Button
                  variant="secondary"
                  size="sm"
                  aria-label={`Show answers from everywhere, not only ${fromOverlay}`}
                  onClick={() =>
                    setSearch({ overlay: undefined, page: undefined })
                  }
                >
                  From {fromOverlay}
                  <X />
                </Button>
              )}
              <Select
                value={search.range ?? "any"}
                onValueChange={(value) =>
                  setSearch({
                    range:
                      value === "any"
                        ? undefined
                        : (value as (typeof submissionRanges)[number]),
                    page: undefined,
                  })
                }
              >
                <SelectTrigger aria-label="When" className="w-auto min-w-32">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="any">Any time</SelectItem>
                  {submissionRanges.map((days) => (
                    <SelectItem key={days} value={days}>
                      Last {days} days
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <SearchField
                ref={searchBox}
                aria-label="Search answers"
                placeholder="Search answers…"
                value={term}
                onChange={(event) => setTerm(event.target.value)}
                className="w-48 max-sm:w-36"
              />
              {editable.length > 0 && (
                <Tooltip content="Add one from a call or an email">
                  <Button
                    variant="secondary"
                    aria-label="Add a submission"
                    onClick={() => {
                      open(undefined);
                      setAdding(true);
                    }}
                  >
                    <Plus />
                    <span className="max-sm:sr-only">Add</span>
                  </Button>
                </Tooltip>
              )}
              <Tooltip content="Download these as CSV">
                <Button asChild variant="secondary">
                  <a href={exportUrl(form.id, query)} download>
                    <Download />
                    Export
                  </a>
                </Button>
              </Tooltip>
            </>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {list.isError ? (
            <div className="p-5">
              <QueryError error={list.error} retry={() => list.refetch()} />
            </div>
          ) : list.isPending ? (
            <div className="p-5">
              <Loading />
            </div>
          ) : !counts.all && !counts.spam && filter === "inbox" && !search.q ? (
            <div className="mx-auto grid max-w-[420px] justify-items-center gap-3 px-5 py-16 text-center">
              <span className="grid size-10 place-content-center rounded-full bg-(--fr-input)">
                <Inbox className="size-4 text-(--fr-component)" />
              </span>
              <h2 className="font-[550] text-[14px] text-foreground">
                No answers yet
              </h2>
              <p className="text-muted-foreground leading-[1.6]">
                {form.status === "draft"
                  ? "Publish the form and put it on a page with the Form block. Answers land here, with where each visitor came from."
                  : form.pages.length
                    ? "Answers land here as visitors send them, with the page, campaign and first visit behind each one."
                    : "The form is live but not on a page yet. Add a Form block in the page editor and choose this form."}
              </p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8">
                    <Checkbox
                      aria-label="Pick every row"
                      checked={
                        allChecked
                          ? true
                          : checked.size
                            ? "indeterminate"
                            : false
                      }
                      onCheckedChange={(value) =>
                        setChecked(
                          value
                            ? new Set(rows.map((row) => row.id))
                            : new Set(),
                        )
                      }
                    />
                  </TableHead>
                  <TableHead className="w-8">
                    <span className="sr-only">Starred</span>
                  </TableHead>
                  {shown.map((field) => (
                    <TableHead key={field.key} className="max-w-60">
                      {field.label || field.key}
                    </TableHead>
                  ))}
                  <TableHead className="max-lg:hidden">Source</TableHead>
                  <TableHead className="text-right">Received</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.length === 0 && (
                  <EmptyRow columns={shown.length + 4}>
                    {search.q
                      ? "No answers match."
                      : `Nothing in ${filterLabels[filter].toLowerCase()}.`}
                  </EmptyRow>
                )}
                {rows.map((row) => {
                  const unread = row.status === "new";
                  const active = row.id === search.open;
                  return (
                    <TableRow
                      key={row.id}
                      data-row={row.id}
                      tabIndex={0}
                      aria-selected={active}
                      data-state={active ? "selected" : undefined}
                      onClick={() => open(row.id)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") open(row.id);
                      }}
                      className={cn(
                        "cursor-default outline-none focus-visible:bg-muted",
                        unread && "font-[550] text-foreground",
                      )}
                    >
                      <TableCell onClick={(event) => event.stopPropagation()}>
                        <Checkbox
                          aria-label="Pick this row"
                          checked={checked.has(row.id)}
                          onCheckedChange={(value) =>
                            setChecked((prev) => {
                              const next = new Set(prev);
                              if (value) next.add(row.id);
                              else next.delete(row.id);
                              return next;
                            })
                          }
                        />
                      </TableCell>
                      <TableCell onClick={(event) => event.stopPropagation()}>
                        <button
                          type="button"
                          aria-label={row.starred ? "Unstar" : "Star"}
                          aria-pressed={row.starred}
                          onClick={() =>
                            run(row.starred ? "unstar" : "star", [row.id])
                          }
                          className="grid size-6 place-content-center rounded text-(--fr-text-muted) hover:text-foreground"
                        >
                          <Star
                            className={cn(
                              "size-3.5",
                              row.starred &&
                                "fill-(--fr-warning) text-(--fr-warning)",
                            )}
                          />
                        </button>
                      </TableCell>
                      {shown.map((field, at) => (
                        <TableCell
                          key={field.key}
                          className="max-w-60 truncate"
                        >
                          {at === 0 && unread && (
                            <>
                              <span
                                aria-hidden="true"
                                className="mr-1.5 inline-block size-1.5 rounded-full bg-tint align-middle"
                              />
                              <span className="sr-only">New: </span>
                            </>
                          )}
                          {answerText(field, row) || (
                            <span className="text-(--fr-text-muted)">—</span>
                          )}
                        </TableCell>
                      ))}
                      <TableCell className="max-w-40 truncate text-muted-foreground max-lg:hidden">
                        {sourceOf(row)}
                      </TableCell>
                      <TableCell
                        className="whitespace-nowrap text-right text-muted-foreground"
                        title={dateTime(row.createdAt)}
                      >
                        {relativeTime(row.createdAt)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </div>
        {list.data && (
          <Pager
            page={list.data.page}
            pageSize={list.data.pageSize}
            total={list.data.total}
            onPage={(page) => setSearch({ page: page > 1 ? page : undefined })}
          />
        )}
        {rows.length > 0 && (
          <div className="flex h-8 shrink-0 items-center gap-3 border-border border-t px-3 text-(--fr-text-muted) max-md:hidden">
            <span>
              <Kbd>j</Kbd> <Kbd>k</Kbd> move
            </span>
            <span>
              <Kbd>x</Kbd> pick
            </span>
            <span>
              <Kbd>s</Kbd> star
            </span>
            <span>
              <Kbd>e</Kbd> archive
            </span>
            <span>
              <Kbd>u</Kbd> unread
            </span>
            <span>
              <Kbd>/</Kbd> search
            </span>
          </div>
        )}
      </div>
      {adding && !search.open && (
        <NewSubmission
          form={form}
          fields={editable}
          onClose={() => setAdding(false)}
          onAdded={(created) => {
            setAdding(false);
            open(created.id);
          }}
        />
      )}
      {search.open && (
        <Detail
          key={search.open}
          form={form}
          id={search.open}
          fields={editable}
          onClose={() => open(undefined)}
          onMove={move}
          canMove={{
            up: index > 0,
            down: index >= 0 && index < rows.length - 1,
          }}
        />
      )}
      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogTitle>
            Delete {count(ids.length)}{" "}
            {ids.length === 1 ? "submission" : "submissions"}?
          </AlertDialogTitle>
          <AlertDialogDescription>
            Their answers are removed for good. Archive them instead to keep a
            copy out of the way. This can't be undone.
          </AlertDialogDescription>
          <div className="flex justify-end gap-2.5">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => run("delete", ids)}>
              Delete
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
