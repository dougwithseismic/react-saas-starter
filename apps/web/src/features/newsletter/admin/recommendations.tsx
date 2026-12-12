/*
 * Admin → Newsletter → Grow → Recommendations (PRD 100, part C2): other
 * newsletters you vouch for, in your order, up to a dozen, each with the
 * clicks it has had from readers (link scanners left out). Readers see
 * them in the Newsletter recommendations block and after they subscribe.
 */
import {
  type AdminRecommendation,
  adminRecommendationListSchema,
  adminRecommendationSchema,
  okSchema,
  type RecommendationInput,
  recommendationHost,
  recommendationInputSchema,
  recommendationLimits,
} from "@repo/contracts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
  createDataTableColumnHelper,
  DataTable,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Field,
  Input,
  SettingsCard,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react";
import { useCallback, useId, useMemo, useState } from "react";
import { QueryError } from "../../../components/query-state";
import { post, remove } from "../../../lib/api";
import { queryClient } from "../../../lib/query-client";
import { ImageField } from "../../store/admin/shared";
import { adminRecommendationsOptions, recommendationsApi } from "../queries";
import { count } from "./shared";

const recCol = createDataTableColumnHelper<AdminRecommendation>();

const recommendationApi = (id: string) =>
  `${recommendationsApi}/${encodeURIComponent(id)}`;

function refresh() {
  void queryClient.invalidateQueries({
    queryKey: adminRecommendationsOptions.queryKey,
  });
  // The public list the blocks read.
  void queryClient.invalidateQueries({ queryKey: ["newsletter-site"] });
}

type Draft = Required<RecommendationInput>;
const draftOf = (row: AdminRecommendation | null): Draft => ({
  name: row?.name ?? "",
  url: row?.url ?? "",
  description: row?.description ?? "",
  image: row?.image ?? "",
});

function RecommendationDialog({
  recommendation,
  onClose,
}: {
  /** The one being changed, or null for a new one. */
  recommendation: AdminRecommendation | null;
  onClose: () => void;
}) {
  const ids = { name: useId(), url: useId(), description: useId() };
  const [draft, setDraft] = useState(() => draftOf(recommendation));
  const [attempted, setAttempted] = useState(false);
  const parsed = recommendationInputSchema.safeParse(draft);
  const issue = (key: keyof Draft) =>
    attempted && !parsed.success
      ? (parsed.error.issues.find((each) => each.path[0] === key)?.message ??
        null)
      : null;
  const set = (key: keyof Draft, value: string) =>
    setDraft((current) => ({ ...current, [key]: value }));
  const save = useMutation({
    mutationFn: (body: RecommendationInput) =>
      recommendation
        ? post(
            recommendationApi(recommendation.id),
            adminRecommendationSchema,
            body,
            "PUT",
          )
        : post(recommendationsApi, adminRecommendationSchema, body),
    onSuccess: () => {
      refresh();
      toast.success(
        recommendation ? "Recommendation saved" : "Recommendation added",
      );
      onClose();
    },
    onError: (error) => toast.error(error.message),
  });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-120">
        <DialogTitle>
          {recommendation ? "Change recommendation" : "Recommend a newsletter"}
        </DialogTitle>
        <DialogDescription>
          Readers see its name, what you say about it and its address, and go to
          it through your site, which counts the click.
        </DialogDescription>
        <form
          noValidate
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            setAttempted(true);
            if (!parsed.success) return;
            save.mutate(parsed.data);
          }}
        >
          <Field label="Name" htmlFor={ids.name} error={issue("name")}>
            <Input
              id={ids.name}
              value={draft.name}
              maxLength={recommendationLimits.name}
              autoFocus
              onChange={(event) => set("name", event.target.value)}
            />
          </Field>
          <Field
            label="Address"
            htmlFor={ids.url}
            error={issue("url")}
            hint="Its sign-up or home page, starting https://"
          >
            <Input
              id={ids.url}
              type="url"
              inputMode="url"
              value={draft.url}
              maxLength={recommendationLimits.url}
              placeholder="https://"
              onChange={(event) => set("url", event.target.value)}
            />
          </Field>
          <Field
            label="Why you recommend it"
            htmlFor={ids.description}
            optional
            error={issue("description")}
          >
            <Textarea
              id={ids.description}
              rows={3}
              value={draft.description}
              maxLength={recommendationLimits.description}
              onChange={(event) => set("description", event.target.value)}
            />
          </Field>
          <ImageField
            label="Logo"
            value={draft.image}
            onChange={(value) => set("image", value)}
          />
          {issue("image") && (
            <p className="text-destructive" role="alert">
              {issue("image")}
            </p>
          )}
          <div className="flex justify-end gap-2.5">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending}>
              {recommendation ? "Save" : "Add it"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function RecommendationsCard({ readOnly }: { readOnly: boolean }) {
  const query = useQuery(adminRecommendationsOptions);
  // The one in the dialog: null adds one, undefined is closed.
  const [editing, setEditing] = useState<
    AdminRecommendation | null | undefined
  >();
  const [deleting, setDeleting] = useState<AdminRecommendation | null>(null);
  const drop = useMutation({
    mutationFn: (row: AdminRecommendation) =>
      remove(recommendationApi(row.id), okSchema),
    onSuccess: () => {
      setDeleting(null);
      refresh();
      toast.success("Recommendation removed");
    },
    onError: (error) => toast.error(error.message),
  });
  const reorder = useMutation({
    mutationFn: (ids: string[]) =>
      post(`${recommendationsApi}/order`, adminRecommendationListSchema, {
        ids,
      }),
    onSuccess: (next) => {
      queryClient.setQueryData(adminRecommendationsOptions.queryKey, next);
      void queryClient.invalidateQueries({ queryKey: ["newsletter-site"] });
    },
    onError: (error) => {
      toast.error(error.message);
      refresh();
    },
  });
  const data = query.data;
  const rows = useMemo(
    () => data?.recommendations ?? [],
    [data?.recommendations],
  );
  const full = !!data && rows.length >= data.max;
  const move = useCallback(
    (from: number, to: number) => {
      const ids = rows.map((row) => row.id);
      const [id] = ids.splice(from, 1);
      if (!id) return;
      ids.splice(to, 0, id);
      reorder.mutate(ids);
    },
    [rows, reorder],
  );
  const columns = useMemo(() => {
    const base = [
      recCol.accessor("name", {
        header: "Newsletter",
        enableSorting: false,
        cell: ({ row }) => {
          const item = row.original;
          return (
            <span className="flex max-w-80 items-center gap-2.5">
              {item.image && (
                <img
                  src={item.image}
                  alt=""
                  className="size-7 shrink-0 rounded-md border border-border object-cover"
                />
              )}
              <span className="grid min-w-0">
                <span className="truncate text-foreground" title={item.name}>
                  {item.name}
                </span>
                <span className="truncate text-muted-foreground">
                  {recommendationHost(item.url)}
                </span>
              </span>
            </span>
          );
        },
      }),
      recCol.accessor("clicks", {
        header: () => <span className="block text-right">Clicks</span>,
        enableSorting: false,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
    ];
    if (readOnly) return base;
    return [
      ...base,
      recCol.display({
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => {
          const item = row.original;
          const index = rows.findIndex((each) => each.id === item.id);
          return (
            <div className="text-right">
              <span className="inline-flex gap-0.5">
                <Button
                  size="icon"
                  variant="ghost"
                  disabled={index <= 0 || reorder.isPending}
                  onClick={() => move(index, index - 1)}
                  aria-label={`Move ${item.name} up`}
                >
                  <ArrowUp />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  disabled={
                    index < 0 || index === rows.length - 1 || reorder.isPending
                  }
                  onClick={() => move(index, index + 1)}
                  aria-label={`Move ${item.name} down`}
                >
                  <ArrowDown />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={() => setEditing(item)}
                  aria-label={`Change ${item.name}`}
                  title="Change"
                >
                  <Pencil />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={() => setDeleting(item)}
                  aria-label={`Remove ${item.name}`}
                  title="Remove"
                >
                  <Trash2 />
                </Button>
              </span>
            </div>
          );
        },
      }),
    ];
  }, [readOnly, rows, reorder.isPending, move]);
  return (
    <SettingsCard
      title="Recommendations"
      description={`Other newsletters you vouch for, up to ${recommendationLimits.count}. Readers see them in the Newsletter recommendations block, and the first ${recommendationLimits.afterSignup} right after they subscribe.`}
    >
      {query.isError ? (
        <QueryError error={query.error} retry={() => query.refetch()} />
      ) : (
        <DataTable
          data={rows}
          columns={columns}
          getRowId={(row) => row.id}
          dense
          pageSize={recommendationLimits.count}
          hideFooterWhenSinglePage
          loading={query.isPending || query.isFetching}
          ariaLabel="Newsletter recommendations"
          emptyState="No recommendations yet. Add a newsletter your readers would like."
        />
      )}
      {!readOnly && data && (
        <div>
          <Button
            size="sm"
            variant="secondary"
            disabled={full}
            title={
              full
                ? `Up to ${recommendationLimits.count} recommendations: remove one first`
                : undefined
            }
            onClick={() => setEditing(null)}
          >
            <Plus />
            Recommend a newsletter
          </Button>
        </div>
      )}
      {editing !== undefined && (
        <RecommendationDialog
          recommendation={editing}
          onClose={() => setEditing(undefined)}
        />
      )}
      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
      >
        <AlertDialogContent>
          <AlertDialogTitle>Remove this recommendation?</AlertDialogTitle>
          <AlertDialogDescription>
            {deleting
              ? `Readers stop seeing ${deleting.name}, and its ${count(deleting.clicks)} ${deleting.clicks === 1 ? "click goes" : "clicks go"} with it.`
              : null}
          </AlertDialogDescription>
          <div className="flex justify-end gap-2.5">
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                if (deleting) drop.mutate(deleting);
              }}
            >
              {drop.isPending ? "Removing…" : "Remove"}
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsCard>
  );
}
