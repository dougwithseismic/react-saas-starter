/*
 * Admin → Roadmap (/admin/roadmap, PRD 167): manage public & internal roadmap
 * items, prioritise by automatic paying voter MRR, update statuses with
 * best-effort voter notifications, and moderate submissions.
 */
import {
  formatRoadmapMrr,
  type RoadmapAdminCreateInput,
  type RoadmapAdminItem,
  type RoadmapCategory,
  type RoadmapStatus,
  roadmapCategories,
  roadmapCategoryLabels,
  roadmapStatuses,
  roadmapStatusLabels,
} from "@repo/contracts";
import {
  Badge,
  Button,
  Checkbox,
  ConfirmAction,
  createDataTableColumnHelper,
  DataTable,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  EmptyState,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ExternalLink,
  EyeOff,
  Map as MapIcon,
  Pencil,
  Pin,
  Plus,
  Trash2,
} from "lucide-react";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { problemOf } from "../../../lib/api";
import { useReadOnly } from "../../admin/export-link";
import { ListToolbar } from "../../admin/list";
import {
  adminCreateRoadmapItem,
  adminDeleteRoadmapItem,
  adminRoadmapOptions,
  adminUpdateRoadmapItem,
  roadmapAdminKey,
  roadmapPublicKey,
} from "../queries";

const statusVariant: Record<
  RoadmapStatus,
  "neutral" | "tint" | "warning" | "success" | "destructive"
> = {
  under_review: "neutral",
  planned: "tint",
  in_progress: "warning",
  shipped: "success",
  declined: "destructive",
};

const col = createDataTableColumnHelper<RoadmapAdminItem>();

function RoadmapItemDialog({
  open,
  editing,
  readOnly,
  onOpenChange,
}: {
  open: boolean;
  editing: RoadmapAdminItem | null;
  readOnly: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState<RoadmapStatus>("planned");
  const [category, setCategory] = useState<RoadmapCategory>("feature");
  const [isPinned, setIsPinned] = useState(false);
  const [isPublic, setIsPublic] = useState(true);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setTitle(editing.title);
      setDescription(editing.description);
      setStatus(editing.status);
      setCategory(editing.category);
      setIsPinned(editing.isPinned);
      setIsPublic(editing.isPublic);
    } else {
      setTitle("");
      setDescription("");
      setStatus("planned");
      setCategory("feature");
      setIsPinned(false);
      setIsPublic(true);
    }
  }, [open, editing]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (editing) {
        return adminUpdateRoadmapItem(editing.id, {
          title,
          description,
          status,
          category,
          isPinned,
          isPublic,
        });
      }
      const input: RoadmapAdminCreateInput = {
        title,
        description,
        status,
        category,
        isPinned,
        isPublic,
      };
      await adminCreateRoadmapItem(input);
      return null;
    },
    onSuccess: async (result) => {
      if (result && result.notifiedVoters > 0) {
        toast.success(
          `Saved changes and notified ${result.notifiedVoters} ${result.notifiedVoters === 1 ? "voter" : "voters"}.`,
        );
      } else {
        toast.success(
          editing ? "Roadmap item updated." : "Roadmap item created.",
        );
      }
      onOpenChange(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: roadmapAdminKey }),
        queryClient.invalidateQueries({ queryKey: roadmapPublicKey }),
      ]);
    },
    onError: (error) => toast.error(problemOf(error)),
  });

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (readOnly) return;
    if (title.trim().length < 3) {
      toast.error("Enter a title of at least 3 characters.");
      return;
    }
    saveMutation.mutate();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(500px,calc(100%-32px))]">
        <DialogTitle>
          {editing ? "Edit roadmap item" : "New roadmap item"}
        </DialogTitle>
        <DialogDescription>
          {editing
            ? "Changing the status automatically notifies verified voters by email when email is configured."
            : "Publish an official roadmap item directly in any status."}
        </DialogDescription>
        <form onSubmit={handleSubmit} className="grid gap-4">
          <Field label="Title" htmlFor="admin-roadmap-title">
            <Input
              id="admin-roadmap-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="e.g. Custom SSO SAML groups"
              maxLength={140}
              disabled={readOnly}
              required
            />
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Status" htmlFor="admin-roadmap-status">
              <Select
                value={status}
                disabled={readOnly}
                onValueChange={(value) => setStatus(value as RoadmapStatus)}
              >
                <SelectTrigger id="admin-roadmap-status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {roadmapStatuses.map((s) => (
                    <SelectItem key={s} value={s}>
                      {roadmapStatusLabels[s]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Category" htmlFor="admin-roadmap-category">
              <Select
                value={category}
                disabled={readOnly}
                onValueChange={(value) => setCategory(value as RoadmapCategory)}
              >
                <SelectTrigger id="admin-roadmap-category">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {roadmapCategories.map((c) => (
                    <SelectItem key={c} value={c}>
                      {roadmapCategoryLabels[c]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
          <Field label="Description" htmlFor="admin-roadmap-desc" optional>
            <Textarea
              id="admin-roadmap-desc"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              rows={4}
              maxLength={4000}
              disabled={readOnly}
              placeholder="Outline scope, target release or context for voters…"
            />
          </Field>
          <div className="grid gap-2.5">
            <div className="flex items-center gap-2 text-[12px] text-foreground">
              <Checkbox
                id="admin-roadmap-pinned"
                checked={isPinned}
                disabled={readOnly}
                onCheckedChange={(checked) => setIsPinned(Boolean(checked))}
              />
              <label htmlFor="admin-roadmap-pinned">
                Pin to top of the roadmap
              </label>
            </div>
            <div className="flex items-center gap-2 text-[12px] text-foreground">
              <Checkbox
                id="admin-roadmap-public"
                checked={isPublic}
                disabled={readOnly}
                onCheckedChange={(checked) => setIsPublic(Boolean(checked))}
              />
              <label htmlFor="admin-roadmap-public">
                Visible on public board (/roadmap)
              </label>
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={readOnly || saveMutation.isPending}>
              {saveMutation.isPending
                ? "Saving…"
                : editing
                  ? "Save changes"
                  : "Create item"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function AdminRoadmapPage() {
  const readOnly = useReadOnly();
  const queryClient = useQueryClient();
  const board = useQuery(adminRoadmapOptions);

  const [statusFilter, setStatusFilter] = useState<"all" | RoadmapStatus>(
    "all",
  );
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<RoadmapAdminItem | null>(null);

  const quickStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: RoadmapStatus }) =>
      adminUpdateRoadmapItem(id, { status }),
    onSuccess: async (result) => {
      if (result.notifiedVoters > 0) {
        toast.success(
          `Moved to ${roadmapStatusLabels[result.item.status]} and notified ${result.notifiedVoters} ${result.notifiedVoters === 1 ? "voter" : "voters"}.`,
        );
      } else {
        toast.success(`Moved to ${roadmapStatusLabels[result.item.status]}.`);
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: roadmapAdminKey }),
        queryClient.invalidateQueries({ queryKey: roadmapPublicKey }),
      ]);
    },
    onError: (error) => toast.error(problemOf(error)),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => adminDeleteRoadmapItem(id),
    onSuccess: async () => {
      toast.success("Roadmap item deleted.");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: roadmapAdminKey }),
        queryClient.invalidateQueries({ queryKey: roadmapPublicKey }),
      ]);
    },
    onError: (error) => toast.error(problemOf(error)),
  });

  const filteredItems = useMemo(() => {
    const rows = board.data?.items ?? [];
    if (statusFilter === "all") return rows;
    return rows.filter((item) => item.status === statusFilter);
  }, [board.data?.items, statusFilter]);

  const columns = useMemo(
    () => [
      col.accessor("title", {
        header: "Item",
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="grid min-w-0 max-w-90 gap-1 py-0.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="truncate font-[550] text-foreground">
                  {item.title}
                </span>
                {item.isPinned && (
                  <Badge variant="tint" className="gap-1">
                    <Pin className="size-2.5" aria-hidden />
                    Pinned
                  </Badge>
                )}
                {!item.isPublic && (
                  <Badge variant="neutral" className="gap-1">
                    <EyeOff className="size-2.5" aria-hidden />
                    Private
                  </Badge>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                <span>{roadmapCategoryLabels[item.category]}</span>
                {item.authorName && <span>· by {item.authorName}</span>}
                <span>
                  · {item.commentCount}{" "}
                  {item.commentCount === 1 ? "comment" : "comments"}
                </span>
              </div>
            </div>
          );
        },
      }),
      col.accessor("status", {
        header: "Status",
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="flex items-center gap-2">
              <Badge variant={statusVariant[item.status]}>
                {roadmapStatusLabels[item.status]}
              </Badge>
              {!readOnly && (
                <Select
                  value={item.status}
                  disabled={
                    quickStatusMutation.isPending &&
                    quickStatusMutation.variables?.id === item.id
                  }
                  onValueChange={(value) =>
                    quickStatusMutation.mutate({
                      id: item.id,
                      status: value as RoadmapStatus,
                    })
                  }
                >
                  <SelectTrigger
                    aria-label={`Change status for ${item.title}`}
                    className="h-7 w-32 text-[11px]"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {roadmapStatuses.map((s) => (
                      <SelectItem key={s} value={s}>
                        {roadmapStatusLabels[s]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          );
        },
      }),
      col.accessor("voteCount", {
        header: "Votes",
        cell: (info) => (
          <span className="font-[600] tabular-nums text-foreground">
            {info.getValue()}
          </span>
        ),
      }),
      col.accessor("voterMrrPence", {
        header: "Voter MRR",
        cell: ({ row }) => {
          const { voterMrrPence, payingVoterCount } = row.original;
          return (
            <div className="grid tabular-nums">
              <span className="font-[600] text-foreground">
                {formatRoadmapMrr(voterMrrPence)}
              </span>
              <span className="text-[11px] text-muted-foreground">
                {payingVoterCount > 0
                  ? `${payingVoterCount} paying ${payingVoterCount === 1 ? "org" : "orgs"}`
                  : "No paying orgs"}
              </span>
            </div>
          );
        },
      }),
      col.display({
        id: "actions",
        header: "Actions",
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={readOnly}
                aria-label={`Edit ${item.title}`}
                onClick={() => {
                  setEditing(item);
                  setDialogOpen(true);
                }}
              >
                <Pencil />
                Edit
              </Button>
              <ConfirmAction
                size="sm"
                title={`Delete "${item.title}"?`}
                description="This permanently removes the roadmap item along with all of its votes and comments."
                confirmLabel="Delete item"
                disabled={readOnly || deleteMutation.isPending}
                onConfirm={() => deleteMutation.mutate(item.id)}
              >
                <Trash2 />
                <span className="sr-only">Delete {item.title}</span>
              </ConfirmAction>
            </div>
          );
        },
      }),
    ],
    [readOnly, quickStatusMutation, deleteMutation],
  );

  const summary = board.data?.summary;

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <ListToolbar title="Roadmap" total={summary?.totalItems}>
        <Button asChild size="sm" variant="secondary">
          <Link to="/roadmap">
            <ExternalLink />
            Public board
          </Link>
        </Button>
        <Button
          size="sm"
          disabled={readOnly}
          title={
            readOnly
              ? "This account is read-only and cannot create roadmap items."
              : undefined
          }
          onClick={() => {
            setEditing(null);
            setDialogOpen(true);
          }}
        >
          <Plus />
          New item
        </Button>
      </ListToolbar>

      {summary && (
        <dl
          className="grid grid-cols-2 gap-px border-border border-b bg-border sm:grid-cols-4"
          aria-label="Roadmap summary"
        >
          <div className="bg-background px-5 py-3">
            <dt className="text-[11px] text-muted-foreground">Total items</dt>
            <dd className="font-[600] text-[18px] text-foreground tabular-nums">
              {summary.totalItems}
            </dd>
          </div>
          <div className="bg-background px-5 py-3">
            <dt className="text-[11px] text-muted-foreground">
              Planned / In progress
            </dt>
            <dd className="font-[600] text-[18px] text-foreground tabular-nums">
              {summary.plannedOrInProgress}
            </dd>
          </div>
          <div className="bg-background px-5 py-3">
            <dt className="text-[11px] text-muted-foreground">Shipped</dt>
            <dd className="font-[600] text-[18px] text-foreground tabular-nums">
              {summary.shippedItems}
            </dd>
          </div>
          <div className="bg-background px-5 py-3">
            <dt className="text-[11px] text-muted-foreground">Total votes</dt>
            <dd className="flex flex-wrap items-baseline gap-2">
              <span className="font-[600] text-[18px] text-foreground tabular-nums">
                {summary.totalVotes}
              </span>
              <span className="text-[11px] text-muted-foreground tabular-nums">
                {formatRoadmapMrr(summary.totalVoterMrrPence)} paying MRR
              </span>
            </dd>
          </div>
        </dl>
      )}

      <div className="min-h-0 flex-1 overflow-auto p-5">
        {board.isLoading ? (
          <Loading />
        ) : board.isError ? (
          <QueryError error={board.error} retry={() => board.refetch()} />
        ) : (
          <DataTable
            data={filteredItems}
            columns={columns}
            getRowId={(row) => row.id}
            pageSize={10}
            ariaLabel="Roadmap items"
            searchPlaceholder="Search title, description or category…"
            searchLabel="Search roadmap items"
            globalFilterFn={(row, query) =>
              row.title.toLowerCase().includes(query) ||
              row.description.toLowerCase().includes(query) ||
              roadmapCategoryLabels[row.category]
                .toLowerCase()
                .includes(query) ||
              roadmapStatusLabels[row.status].toLowerCase().includes(query)
            }
            toolbar={
              <Select
                value={statusFilter}
                onValueChange={(value) =>
                  setStatusFilter(value as "all" | RoadmapStatus)
                }
              >
                <SelectTrigger
                  aria-label="Filter by status"
                  className="h-8 w-40 text-[12px]"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All statuses</SelectItem>
                  {roadmapStatuses.map((s) => (
                    <SelectItem key={s} value={s}>
                      {roadmapStatusLabels[s]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            }
            emptyState={
              <EmptyState
                icon={<MapIcon className="size-5" />}
                title="No roadmap items yet"
                description="Create an official item or let users submit requests on /roadmap."
              />
            }
          />
        )}
      </div>

      <RoadmapItemDialog
        open={dialogOpen}
        editing={editing}
        readOnly={readOnly}
        onOpenChange={setDialogOpen}
      />
    </div>
  );
}
