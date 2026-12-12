/*
 * Admin → Forms (PRD 73): every form with its status, how many answers it
 * has and how many are new, most recently edited first. Pick several to
 * close, reopen, duplicate or delete them together.
 */
import { type FormSummary, formStatusLabels } from "@repo/contracts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Badge,
  Button,
  Checkbox,
  createDataTableColumnHelper,
  DataTable,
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
  EmptyState as UiEmptyState,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import {
  ClipboardList,
  Copy,
  Inbox,
  Lock,
  LockOpen,
  MoreHorizontal,
  Pencil,
  Plus,
  TextCursorInput,
  Trash2,
} from "lucide-react";
import { type SyntheticEvent, useEffect, useMemo, useState } from "react";
import { QueryError } from "../../../components/query-state";
import { relativeTime } from "../../account/shared";
import { ListToolbar } from "../../admin/list";
import { count } from "../../experiments/queries";
import { formsOptions } from "../api";
import { type BulkAction, useFormActions } from "./actions";

const stop = (event: SyntheticEvent) => event.stopPropagation();

export function FormStatusBadge({
  status,
  unpublished,
}: {
  status: FormSummary["status"];
  unpublished?: boolean;
}) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <Badge
        variant={
          status === "live"
            ? "success"
            : status === "closed"
              ? "warning"
              : "neutral"
        }
      >
        {formStatusLabels[status]}
      </Badge>
      {unpublished && status !== "draft" && (
        <span className="text-(--fr-text-muted) text-[11px]">Edited</span>
      )}
    </span>
  );
}

function NewFormButton() {
  return (
    <Button asChild>
      <Link to="/admin/forms/new">
        <Plus />
        New form
      </Link>
    </Button>
  );
}

function EmptyState() {
  return (
    <div className="mx-auto grid max-w-[440px] justify-items-center gap-3 px-5 py-16 text-center">
      <span className="grid size-10 place-content-center rounded-full bg-(--fr-input)">
        <ClipboardList className="size-4 text-(--fr-component)" />
      </span>
      <h2 className="font-[550] text-[14px] text-foreground">
        Collect leads, bookings and feedback
      </h2>
      <p className="text-muted-foreground leading-[1.6]">
        Build a form with steps and rules, drop it on any page with the Form
        block, and every answer lands in an inbox with where the visitor came
        from. Start from a template or a blank form.
      </p>
      <NewFormButton />
    </div>
  );
}

function RowActions({
  form,
  onRename,
  onDelete,
}: {
  form: FormSummary;
  onRename: () => void;
  onDelete: () => void;
}) {
  const navigate = useNavigate();
  const { act } = useFormActions({
    onDuplicated: (copy) =>
      void navigate({
        to: "/admin/forms/$formId",
        params: { formId: copy.id },
      }),
  });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Actions for ${form.name}`}
          onClick={stop}
          onKeyDown={stop}
        >
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48" onClick={stop}>
        <DropdownMenuItem asChild>
          <Link to="/admin/forms/$formId" params={{ formId: form.id }}>
            <Pencil />
            Edit form
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link
            to="/admin/forms/$formId"
            params={{ formId: form.id }}
            search={{ tab: "submissions" }}
          >
            <Inbox />
            Submissions
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onRename}>
          <TextCursorInput />
          Rename…
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => act.mutate({ id: form.id, action: "duplicate" })}
        >
          <Copy />
          Duplicate
        </DropdownMenuItem>
        {form.status === "live" && (
          <DropdownMenuItem
            onSelect={() => act.mutate({ id: form.id, action: "close" })}
          >
            <Lock />
            Close form
          </DropdownMenuItem>
        )}
        {form.status === "closed" && (
          <DropdownMenuItem
            onSelect={() => act.mutate({ id: form.id, action: "reopen" })}
          >
            <LockOpen />
            Reopen form
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={onDelete}>
          <Trash2 />
          Delete…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function RenameFormDialog({
  form,
  onClose,
}: {
  form: FormSummary | null;
  onClose: () => void;
}) {
  const { rename } = useFormActions();
  const [name, setName] = useState("");
  useEffect(() => {
    if (form) setName(form.name);
  }, [form]);
  const trimmed = name.trim();
  return (
    <Dialog open={!!form} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!form || !trimmed) return;
            if (trimmed === form.name) return onClose();
            rename.mutate(
              { id: form.id, name: trimmed },
              { onSuccess: onClose },
            );
          }}
        >
          <div className="grid gap-1">
            <DialogTitle>Rename form</DialogTitle>
            <DialogDescription>
              The name is only shown in Admin. Its address stays /{form?.slug}.
            </DialogDescription>
          </div>
          <Field label="Name" htmlFor="form-rename">
            <Input
              id="form-rename"
              autoFocus
              maxLength={120}
              value={name}
              onChange={(event) => setName(event.target.value)}
              onFocus={(event) => event.currentTarget.select()}
            />
          </Field>
          <DialogFooter>
            <Button variant="secondary" type="button" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!trimmed || rename.isPending}>
              Rename
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteFormDialog({
  form,
  onClose,
  onDeleted,
}: {
  form: Pick<FormSummary, "id" | "name" | "submissions"> | null;
  onClose: () => void;
  onDeleted?: () => void;
}) {
  const { destroy } = useFormActions({ onDeleted });
  return (
    <AlertDialog open={!!form} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogTitle>Delete “{form?.name}”?</AlertDialogTitle>
        <AlertDialogDescription>
          {form?.submissions
            ? `Its ${count(form.submissions)} ${form.submissions === 1 ? "submission goes" : "submissions go"} with it, and Form blocks showing it go blank. Export the submissions first if you need them. This can't be undone.`
            : "Form blocks showing it go blank. This can't be undone."}
        </AlertDialogDescription>
        <div className="flex justify-end gap-2.5">
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={() =>
              form && destroy.mutate(form.id, { onSettled: onClose })
            }
          >
            Delete form
          </AlertDialogAction>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function DeleteFormsDialog({
  forms,
  onClose,
  onDeleted,
}: {
  forms: FormSummary[] | null;
  onClose: () => void;
  // With the ids of any forms that couldn't be deleted.
  onDeleted: (failed: string[]) => void;
}) {
  const { bulk } = useFormActions();
  const answers = (forms ?? []).reduce(
    (sum, form) => sum + form.submissions,
    0,
  );
  const many = (forms?.length ?? 0) === 1 ? "form" : "forms";
  return (
    <AlertDialog open={!!forms} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogTitle>
          Delete {count(forms?.length ?? 0)} {many}?
        </AlertDialogTitle>
        <AlertDialogDescription>
          {answers
            ? `Their ${count(answers)} ${answers === 1 ? "submission goes" : "submissions go"} with them, and Form blocks showing them go blank. Export the submissions first if you need them. This can't be undone.`
            : "Form blocks showing them go blank. This can't be undone."}
        </AlertDialogDescription>
        <div className="flex justify-end gap-2.5">
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={() =>
              forms &&
              bulk.mutate(
                { ids: forms.map((form) => form.id), action: "delete" },
                {
                  onSuccess: (results, { ids }) =>
                    onDeleted(
                      ids.filter(
                        (_, index) => results[index]?.status === "rejected",
                      ),
                    ),
                  onSettled: onClose,
                },
              )
            }
          >
            Delete {many}
          </AlertDialogAction>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

const formCol = createDataTableColumnHelper<FormSummary>();

export default function AdminFormsPage() {
  const search = useSearch({ from: "/admin/forms" });
  const navigate = useNavigate({ from: "/admin/forms" });
  const query = useQuery(formsOptions);
  const [deleting, setDeleting] = useState<FormSummary | null>(null);
  const [renaming, setRenaming] = useState<FormSummary | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [deletingMany, setDeletingMany] = useState<FormSummary[] | null>(null);
  const { bulk } = useFormActions();
  const all = query.data?.forms ?? [];
  const term = search.q?.toLowerCase() ?? "";
  const forms = useMemo(
    () =>
      term
        ? all.filter(
            (form) =>
              form.name.toLowerCase().includes(term) ||
              form.slug.includes(term),
          )
        : all,
    [all, term],
  );
  // Only forms still listed (and shown by the search) stay picked.
  const picked = forms.filter((form) => checked.has(form.id));
  const allPicked = forms.length > 0 && picked.length === forms.length;
  const toggle = (id: string, on: boolean) =>
    setChecked((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const clear = () => setChecked(new Set());
  // Afterwards only the forms that couldn't be changed stay picked.
  const run = (action: BulkAction, targets: FormSummary[]) =>
    bulk.mutate(
      { ids: targets.map((form) => form.id), action },
      {
        onSuccess: (results, { ids }) =>
          setChecked(
            new Set(
              ids.filter((_, index) => results[index]?.status === "rejected"),
            ),
          ),
      },
    );
  const live = picked.filter((form) => form.status === "live");
  const closed = picked.filter((form) => form.status === "closed");
  useEffect(() => {
    if (!checked.size) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.querySelector("[role=dialog]"))
        setChecked(new Set());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [checked.size]);
  const open = (form: FormSummary, tab?: "submissions") =>
    void navigate({
      to: "/admin/forms/$formId",
      params: { formId: form.id },
      search: tab ? { tab } : {},
    });

  // biome-ignore lint/correctness/useExhaustiveDependencies: helpers close over current selection & navigate
  const columns = useMemo(
    () => [
      formCol.display({
        id: "select",
        enableSorting: false,
        header: () => (
          <Checkbox
            aria-label="Pick every form"
            checked={allPicked ? true : picked.length ? "indeterminate" : false}
            onCheckedChange={(value) =>
              setChecked(
                value === true
                  ? new Set(forms.map((form) => form.id))
                  : new Set(),
              )
            }
          />
        ),
        cell: ({ row }) => {
          const form = row.original;
          return (
            // biome-ignore lint/a11y/noStaticElementInteractions: stop checkbox click from navigating into form
            <span
              className="inline-flex items-center"
              onClick={stop}
              onKeyDown={stop}
            >
              <Checkbox
                aria-label={`Pick ${form.name}`}
                checked={checked.has(form.id)}
                onCheckedChange={(value) => toggle(form.id, value === true)}
              />
            </span>
          );
        },
      }),
      formCol.accessor("name", {
        header: "Form",
        cell: ({ row }) => {
          const form = row.original;
          return (
            <div className="grid min-w-0 max-w-80">
              <span className="truncate font-[550] text-foreground">
                {form.name}
              </span>
              <span className="truncate text-(--fr-text-muted) text-[11px]">
                /{form.slug}
              </span>
            </div>
          );
        },
      }),
      formCol.accessor("status", {
        header: "Status",
        cell: ({ row }) => (
          <FormStatusBadge
            status={row.original.status}
            unpublished={row.original.unpublished}
          />
        ),
      }),
      formCol.accessor("submissions", {
        header: "Submissions",
        cell: ({ row }) => {
          const form = row.original;
          return (
            <span className="flex items-center justify-end gap-1.5 tabular-nums">
              {form.newSubmissions > 0 && (
                <button
                  type="button"
                  onClick={(event) => {
                    stop(event);
                    open(form, "submissions");
                  }}
                >
                  <Badge variant="tint">{count(form.newSubmissions)} new</Badge>
                </button>
              )}
              {count(form.submissions)}
            </span>
          );
        },
      }),
      formCol.accessor("lastSubmissionAt", {
        header: "Last answer",
        cell: (info) => (
          <span className="whitespace-nowrap text-muted-foreground tabular-nums">
            {info.getValue() ? relativeTime(info.getValue() as string) : "—"}
          </span>
        ),
      }),
      formCol.accessor("updatedAt", {
        header: "Edited",
        cell: (info) => (
          <span className="whitespace-nowrap text-muted-foreground tabular-nums">
            {relativeTime(info.getValue())}
          </span>
        ),
      }),
      formCol.display({
        id: "actions",
        enableSorting: false,
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => (
          <div className="flex justify-end">
            <RowActions
              form={row.original}
              onRename={() => setRenaming(row.original)}
              onDelete={() => setDeleting(row.original)}
            />
          </div>
        ),
      }),
    ],
    [allPicked, picked.length, forms, checked],
  );

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {picked.length ? (
        <div
          role="toolbar"
          aria-label="Picked forms"
          className="flex h-12.75 shrink-0 items-center gap-2 overflow-x-auto border-border border-b px-2.5"
        >
          <span className="whitespace-nowrap pl-2.5 font-[550] text-foreground">
            {count(picked.length)} selected
          </span>
          {live.length > 0 && (
            <Button
              variant="secondary"
              size="sm"
              disabled={bulk.isPending}
              onClick={() => run("close", live)}
            >
              <Lock />
              {live.length < picked.length
                ? `Close ${count(live.length)} live`
                : "Close"}
            </Button>
          )}
          {closed.length > 0 && (
            <Button
              variant="secondary"
              size="sm"
              disabled={bulk.isPending}
              onClick={() => run("reopen", closed)}
            >
              <LockOpen />
              {closed.length < picked.length
                ? `Reopen ${count(closed.length)} closed`
                : "Reopen"}
            </Button>
          )}
          <Button
            variant="secondary"
            size="sm"
            disabled={bulk.isPending}
            onClick={() => run("duplicate", picked)}
          >
            <Copy />
            Duplicate
          </Button>
          <Button
            variant="danger"
            size="sm"
            disabled={bulk.isPending}
            onClick={() => setDeletingMany(picked)}
          >
            <Trash2 />
            Delete
          </Button>
          <span className="flex-1" />
          <Button variant="ghost" size="sm" onClick={clear}>
            Clear
          </Button>
        </div>
      ) : (
        <ListToolbar title="Forms" total={query.data?.forms.length}>
          <NewFormButton />
        </ListToolbar>
      )}
      <div className="min-h-0 flex-1 overflow-auto p-5 max-sm:p-3">
        {query.isError ? (
          <QueryError error={query.error} retry={() => query.refetch()} />
        ) : !query.isPending && all.length === 0 ? (
          <EmptyState />
        ) : (
          <DataTable
            data={forms}
            columns={columns}
            getRowId={(form) => form.id}
            ariaLabel="Forms"
            pageSize={10}
            hideFooterWhenSinglePage
            loading={query.isPending}
            searchPlaceholder="Search forms…"
            searchLabel="Search forms"
            searchValue={search.q ?? ""}
            onSearchChange={(q) =>
              void navigate({
                search: (prev) => ({ ...prev, q: q || undefined }),
              })
            }
            onRowClick={(form) => open(form)}
            isRowSelected={(form) => checked.has(form.id)}
            emptyState={
              <UiEmptyState
                icon={<ClipboardList className="size-5" />}
                title="No forms match."
              />
            }
          />
        )}
      </div>
      <DeleteFormDialog
        form={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={() => deleting && toggle(deleting.id, false)}
      />
      <DeleteFormsDialog
        forms={deletingMany}
        onClose={() => setDeletingMany(null)}
        onDeleted={(failed) => setChecked(new Set(failed))}
      />
      <RenameFormDialog form={renaming} onClose={() => setRenaming(null)} />
    </div>
  );
}
