/*
 * Admin → Overlays (PRD 79, part C; PRD 88): every modal, slide-in,
 * banner, corner card and full-screen takeover, what opens it, who sees it
 * and how often, in priority order: when several would open at once, the
 * higher one goes first (drag a row, or Alt+Arrow on its handle, to move
 * it). Quiet time above the list keeps them from piling up. Each opens in
 * the page editor; a row's menu copies the link that opens it, publishes
 * (after the same checks as the editor), unpublishes or deletes it.
 * Viewers read the list and browse the starters.
 */
import {
  isReadOnly,
  type OverlayList,
  type OverlayQuietMode,
  type OverlayRules,
  type OverlaySiteRulesInput,
  type OverlaySummary,
  overlayCapLabels,
  overlayHref,
  overlayKindLabels,
  overlayPositionLabels,
  overlayRuleLimits,
  overlayRulesSchema,
  overlaySettingsSchema,
  overlayTriggerSummary,
  overlayWhoSummary,
  pageSchema,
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
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowUp,
  Copy,
  EyeOff,
  GripVertical,
  LayoutGrid,
  MoreHorizontal,
  PanelsTopLeft,
  Pencil,
  Plus,
  Send,
  Trash2,
} from "lucide-react";
import {
  type KeyboardEvent,
  type SyntheticEvent,
  useEffect,
  useId,
  useState,
} from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post, remove } from "../../lib/api";
import { relativeTime } from "../account/shared";
import { sessionOptions } from "../auth/queries";
import { formsQueryKey } from "../forms/api";
import { ClickableRow, EmptyRow, ListToolbar } from "./list";
import { usePublishChecks } from "./publish-checks";
import {
  adminKey,
  overlayRulesOptions,
  overlaysOptions,
  pageOptions,
  pagesKey,
} from "./queries";

const stop = (event: SyntheticEvent) => event.stopPropagation();

function NewOverlayButton() {
  return (
    <Button asChild>
      <Link to="/admin/overlays/new">
        <Plus />
        New overlay
      </Link>
    </Button>
  );
}

/** The gallery for a viewer, who can look at every starter but not use one. */
function BrowseStartersButton() {
  return (
    <Button variant="secondary" asChild>
      <Link to="/admin/overlays/new">
        <LayoutGrid />
        Browse starters
      </Link>
    </Button>
  );
}

function EmptyState({ readOnly }: { readOnly: boolean }) {
  return (
    <div className="mx-auto grid max-w-[440px] justify-items-center gap-3 px-5 py-16 text-center">
      <span className="grid size-10 place-content-center rounded-full bg-(--fr-input)">
        <PanelsTopLeft className="size-4 text-(--fr-component)" />
      </span>
      <h2 className="font-[550] text-[14px] text-foreground">
        Pop up a signup, an offer or a notice
      </h2>
      <p className="text-muted-foreground leading-[1.6]">
        An overlay is a modal, a slide-in, a banner, a corner card or a
        full-screen takeover, designed over your pages. A button opens it, or it
        opens itself when visitors scroll, wait or head to leave, as often as
        you allow.
      </p>
      {readOnly ? <BrowseStartersButton /> : <NewOverlayButton />}
    </div>
  );
}

const quietOptions: [OverlayQuietMode, string][] = [
  ["off", "Off"],
  ["visit", "One per visit"],
  ["minutes", "One every few minutes"],
];

/**
 * Quiet time: at most one overlay opening by itself per visit, or one every
 * few minutes, across the site. Saved as it changes.
 */
function QuietTime({ readOnly }: { readOnly: boolean }) {
  const queryClient = useQueryClient();
  const rules = useQuery(overlayRulesOptions);
  const id = useId();
  const save = useMutation({
    mutationFn: (input: OverlaySiteRulesInput) =>
      post("/api/admin/overlays/rules", overlayRulesSchema, input, "PUT"),
    onSuccess: (saved) => {
      queryClient.setQueryData(overlayRulesOptions.queryKey, saved);
      toast.success(
        saved.quiet === "off"
          ? "Quiet time is off"
          : saved.quiet === "visit"
            ? "Quiet time: one overlay per visit"
            : `Quiet time: one overlay every ${saved.minutes} minutes`,
      );
    },
    onError: (error) => toast.error(error.message),
  });
  const quiet = rules.data?.quiet ?? "off";
  const saved = rules.data?.minutes ?? 10;
  const [minutes, setMinutes] = useState(String(saved));
  useEffect(() => setMinutes(String(saved)), [saved]);
  const { min, max } = overlayRuleLimits.quietMinutes;
  const commit = () => {
    // Enter saves; the blur that may follow mustn't save it again.
    if (save.isPending) return;
    const next = Number(minutes);
    if (!Number.isInteger(next) || next < min || next > max) {
      toast.error(`Choose ${min} to ${max} minutes`);
      return setMinutes(String(saved));
    }
    if (next !== saved) save.mutate({ quiet, minutes: next });
  };
  if (rules.isError)
    return (
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 border-border border-b px-5 py-2.5 text-[13px]">
        <span className="font-[550] text-foreground">Quiet time</span>
        <span className="text-muted-foreground">
          Couldn't load it: {rules.error.message}
        </span>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void rules.refetch()}
        >
          Try again
        </Button>
      </div>
    );
  return (
    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 border-border border-b px-5 py-2.5 text-[13px]">
      <label htmlFor={id} className="font-[550] text-foreground">
        Quiet time
      </label>
      <Select
        value={quiet}
        disabled={readOnly || rules.isPending || save.isPending}
        onValueChange={(next) =>
          save.mutate({ quiet: next as OverlayQuietMode, minutes: saved })
        }
      >
        <SelectTrigger id={id} className="w-48">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {quietOptions.map(([value, label]) => (
            <SelectItem key={value} value={value}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {quiet === "minutes" && (
        <span className="flex items-center gap-1.5">
          <Input
            aria-label="Minutes between overlays"
            inputMode="numeric"
            className="w-16 tabular-nums"
            value={minutes}
            disabled={readOnly}
            onChange={(event) => setMinutes(event.target.value)}
            onBlur={commit}
            onKeyDown={(event) => event.key === "Enter" && commit()}
          />
          <span className="text-muted-foreground">minutes</span>
        </span>
      )}
      <span className="min-w-0 basis-full text-[12px] text-muted-foreground sm:basis-auto sm:flex-1">
        {quiet === "off"
          ? "Each overlay follows its own rules. When several would open at once, the higher one goes first."
          : "Only overlays that open by themselves count. The higher one in the list goes first, and links always open theirs."}
      </span>
    </div>
  );
}

/** Moves an overlay in the priority order, and saves the order. */
function useReorder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (order: string[]) =>
      post("/api/admin/overlays/order", overlayRulesSchema, { order }, "PUT"),
    onMutate: async (order) => {
      await queryClient.cancelQueries({ queryKey: overlaysOptions.queryKey });
      const before = queryClient.getQueryData<OverlayList>(
        overlaysOptions.queryKey,
      );
      if (before)
        queryClient.setQueryData<OverlayList>(overlaysOptions.queryKey, {
          overlays: order.flatMap(
            (id) => before.overlays.find((overlay) => overlay.id === id) ?? [],
          ),
        });
      return { before };
    },
    onSuccess: (saved: OverlayRules) =>
      queryClient.setQueryData(overlayRulesOptions.queryKey, saved),
    onError: (error, _, context) => {
      if (context?.before)
        queryClient.setQueryData(overlaysOptions.queryKey, context.before);
      toast.error(error.message);
    },
    onSettled: () =>
      void queryClient.invalidateQueries({
        queryKey: overlaysOptions.queryKey,
      }),
  });
}

/** An overlay's place in the order: a handle to drag, or Alt+Arrow keys. */
function PriorityHandle({
  overlay,
  place,
  total,
  movable,
  onMove,
}: {
  overlay: OverlaySummary;
  place: number;
  total: number;
  movable: boolean;
  onMove: (to: number) => void;
}) {
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (!movable || !event.altKey) return;
    if (event.key === "ArrowUp" && place > 0) {
      event.preventDefault();
      onMove(place - 1);
    }
    if (event.key === "ArrowDown" && place < total - 1) {
      event.preventDefault();
      onMove(place + 1);
    }
  };
  if (!movable)
    return (
      <span
        className="block w-6 text-center text-muted-foreground tabular-nums"
        title="Priority"
      >
        {place + 1}
      </span>
    );
  return (
    <button
      type="button"
      data-priority-handle={overlay.id}
      aria-label={`${overlay.title}: priority ${place + 1} of ${total}. Alt+Up or Alt+Down to move it`}
      aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
      onClick={stop}
      onKeyDown={onKeyDown}
      className="flex h-7 cursor-grab items-center gap-0.5 rounded-sm pr-1 text-muted-foreground tabular-nums outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
    >
      <GripVertical aria-hidden className="size-3.5" />
      {place + 1}
    </button>
  );
}

function OverlayStatus({ overlay }: { overlay: OverlaySummary }) {
  if (overlay.status === "draft") return <Badge variant="neutral">Draft</Badge>;
  return (
    <span className="flex items-center gap-2">
      <Badge variant="tint">Published</Badge>
      {overlay.hasUnpublishedChanges && <Badge variant="label">Edited</Badge>}
    </span>
  );
}

/** Copies the link that opens an overlay, for a button on any page. */
export function copyOverlayLink(name: string) {
  void navigator.clipboard
    .writeText(overlayHref(name))
    .then(() => toast.success(`Copied ${overlayHref(name)}`))
    .catch(() => toast.error("Couldn't copy the link"));
}

function RowActions({
  overlay,
  readOnly,
  onDelete,
  onMove,
}: {
  overlay: OverlaySummary;
  readOnly: boolean;
  onDelete: () => void;
  /** Moves it up or down the priority order; absent when it can't move. */
  onMove?: { up?: () => void; down?: () => void };
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const path = `/api/admin/pages/${encodeURIComponent(overlay.id)}`;
  const unpublish = useMutation({
    mutationFn: () => post(`${path}/unpublish`, pageSchema),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: adminKey });
      toast.success(`Unpublished ${overlay.title}: visitors no longer see it`);
    },
    onError: (error) => toast.error(error.message),
  });
  // The same checks as the editor's Publish, on the saved draft.
  const publish = usePublishChecks({
    pageId: overlay.id,
    title: overlay.title,
    prepare: async () => {
      const { content } = await queryClient.fetchQuery({
        ...pageOptions(overlay.id),
        staleTime: 0,
      });
      return {
        overlay: true,
        settings:
          overlaySettingsSchema.safeParse(content.ROOT?.props.overlay).data ??
          null,
        content,
      };
    },
    publish: async (forms) => {
      await post(`${path}/publish`, pageSchema, forms.length ? { forms } : {});
      void queryClient.invalidateQueries({ queryKey: adminKey });
      if (forms.length)
        void queryClient.invalidateQueries({ queryKey: formsQueryKey });
      toast.success(
        forms.length === 0
          ? `Published ${overlay.title}`
          : `Published ${overlay.title} and its ${forms.length === 1 ? "form" : "forms"}`,
      );
    },
    fix: (section) =>
      void navigate({
        to: "/admin/pages/$pageId/edit",
        params: { pageId: overlay.id },
        search: { panel: "overlay", section },
      }),
  });
  const failed = publish.error;
  useEffect(() => {
    if (failed) toast.error(failed.message);
  }, [failed]);
  const busy = publish.pending || unpublish.isPending;
  const upToDate =
    overlay.status === "published" && !overlay.hasUnpublishedChanges;
  return (
    <>
      {publish.dialog}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Actions for ${overlay.title}`}
            onClick={stop}
            onKeyDown={stop}
          >
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-48" onClick={stop}>
          <DropdownMenuItem asChild>
            <Link
              to="/admin/pages/$pageId/edit"
              params={{ pageId: overlay.id }}
            >
              <Pencil />
              Edit overlay
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => copyOverlayLink(overlay.name)}>
            <Copy />
            Copy link to open it
          </DropdownMenuItem>
          {!readOnly && onMove && (onMove.up || onMove.down) && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled={!onMove.up} onSelect={onMove.up}>
                <ArrowUp />
                Move up
              </DropdownMenuItem>
              <DropdownMenuItem disabled={!onMove.down} onSelect={onMove.down}>
                <ArrowDown />
                Move down
              </DropdownMenuItem>
            </>
          )}
          {!readOnly && !upToDate && (
            <DropdownMenuItem disabled={busy} onSelect={publish.start}>
              <Send />
              {overlay.status === "published" ? "Publish changes" : "Publish"}
            </DropdownMenuItem>
          )}
          {!readOnly && overlay.status === "published" && (
            <DropdownMenuItem
              disabled={busy}
              onSelect={() => unpublish.mutate()}
            >
              <EyeOff />
              Unpublish
            </DropdownMenuItem>
          )}
          {!readOnly && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={onDelete}>
                <Trash2 />
                Delete…
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

function DeleteOverlayDialog({
  overlay,
  onClose,
}: {
  overlay: OverlaySummary | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const destroy = useMutation({
    mutationFn: (id: string) =>
      remove(`/api/admin/pages/${encodeURIComponent(id)}`),
    onSuccess: (_, id) => {
      queryClient.removeQueries({ queryKey: [...pagesKey, id] });
      void queryClient.invalidateQueries({ queryKey: adminKey });
      toast.success("Overlay deleted");
    },
    onError: (error) => toast.error(error.message),
  });
  return (
    <AlertDialog open={!!overlay} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogTitle>Delete “{overlay?.title}”?</AlertDialogTitle>
        <AlertDialogDescription>
          Visitors stop seeing it at once, and buttons that open it do nothing.
          Its submissions stay with their form. This can't be undone.
        </AlertDialogDescription>
        <div className="flex justify-end gap-2.5">
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={() =>
              overlay && destroy.mutate(overlay.id, { onSettled: onClose })
            }
          >
            Delete overlay
          </AlertDialogAction>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export default function AdminOverlaysPage() {
  const search = useSearch({ from: "/admin/overlays" });
  const navigate = useNavigate({ from: "/admin/overlays" });
  const query = useQuery(overlaysOptions);
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  const [deleting, setDeleting] = useState<OverlaySummary | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const reorder = useReorder();
  const all = query.data?.overlays ?? [];
  const titles = Object.fromEntries(
    all.map((overlay) => [overlay.id, overlay.title]),
  );
  const term = search.q?.toLowerCase() ?? "";
  const overlays = term
    ? all.filter(
        (overlay) =>
          overlay.title.toLowerCase().includes(term) ||
          overlay.name.includes(term),
      )
    : all;
  const open = (overlay: OverlaySummary) =>
    void navigate({
      to: "/admin/pages/$pageId/edit",
      params: { pageId: overlay.id },
    });
  // The order changes on the whole list only, never a search's part of it.
  const movable = !readOnly && !term && all.length > 1;
  const move = (id: string, to: number) => {
    const ids = all.map((overlay) => overlay.id);
    const from = ids.indexOf(id);
    if (from < 0 || to < 0 || to >= ids.length || from === to) return;
    ids.splice(from, 1);
    ids.splice(to, 0, id);
    reorder.mutate(ids);
    // Focus stays with the overlay moved, wherever it ends up.
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement>(
          `[data-priority-handle="${CSS.escape(id)}"]`,
        )
        ?.focus(),
    );
  };
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ListToolbar
        title="Overlays"
        total={query.data?.overlays.length}
        search={search.q}
        onSearch={
          all.length
            ? (q) =>
                void navigate({
                  search: (prev) => ({ ...prev, q: q || undefined }),
                })
            : undefined
        }
      >
        {readOnly ? <BrowseStartersButton /> : <NewOverlayButton />}
      </ListToolbar>
      {all.length > 0 && <QuietTime readOnly={readOnly} />}
      <div className="min-h-0 flex-1 overflow-auto">
        {query.isError ? (
          <div className="p-5">
            <QueryError error={query.error} retry={() => query.refetch()} />
          </div>
        ) : query.isPending ? (
          <div className="p-5">
            <Loading />
          </div>
        ) : all.length === 0 ? (
          <EmptyState readOnly={readOnly} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-12">
                  <span title="When several would open at once, the higher one goes first">
                    Priority
                  </span>
                </TableHead>
                <TableHead>Overlay</TableHead>
                <TableHead className="max-sm:hidden">Kind</TableHead>
                <TableHead className="max-md:hidden">Shows</TableHead>
                <TableHead className="max-lg:hidden">How often</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="max-lg:hidden">Edited</TableHead>
                <TableHead className="w-10">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {overlays.length === 0 && (
                <EmptyRow columns={8}>No overlays match.</EmptyRow>
              )}
              {overlays.map((overlay) => {
                const settings = overlay.settings;
                const place = all.indexOf(overlay);
                return (
                  <ClickableRow
                    key={overlay.id}
                    aria-label={`Edit ${overlay.title}`}
                    onActivate={() => open(overlay)}
                    draggable={movable}
                    data-dragging={dragging === overlay.id || undefined}
                    className="data-dragging:opacity-50"
                    onDragStart={(event) => {
                      setDragging(overlay.id);
                      event.dataTransfer.effectAllowed = "move";
                      event.dataTransfer.setData("text/plain", overlay.name);
                    }}
                    onDragEnd={() => setDragging(null)}
                    onDragOver={(event) => {
                      if (dragging) event.preventDefault();
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      if (dragging) move(dragging, place);
                      setDragging(null);
                    }}
                  >
                    <TableCell>
                      <PriorityHandle
                        overlay={overlay}
                        place={place}
                        total={all.length}
                        movable={movable}
                        onMove={(to) => move(overlay.id, to)}
                      />
                    </TableCell>
                    <TableCell>
                      <div className="grid min-w-0">
                        <span className="truncate font-[550] text-foreground">
                          {overlay.title}
                        </span>
                        <span className="truncate font-mono text-(--fr-text-muted) text-[11px]">
                          {overlayHref(overlay.name)}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="text-muted-foreground max-sm:hidden">
                      {settings
                        ? `${overlayKindLabels[settings.kind]} · ${overlayPositionLabels[settings.position]}`
                        : "—"}
                    </TableCell>
                    <TableCell className="max-md:hidden">
                      {settings ? (
                        <div className="grid min-w-0">
                          <span className="truncate text-foreground">
                            {overlayTriggerSummary(settings)}
                          </span>
                          <span className="truncate text-(--fr-text-muted)">
                            {overlayWhoSummary(settings, { overlays: titles })}
                          </span>
                        </div>
                      ) : (
                        <span className="text-destructive">
                          Settings need fixing
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-muted-foreground max-lg:hidden">
                      {settings
                        ? settings.frequency.cap === "days"
                          ? `Every ${settings.frequency.days} ${settings.frequency.days === 1 ? "day" : "days"}`
                          : overlayCapLabels[settings.frequency.cap]
                        : "—"}
                    </TableCell>
                    <TableCell>
                      <OverlayStatus overlay={overlay} />
                    </TableCell>
                    <TableCell className="text-muted-foreground max-lg:hidden">
                      {relativeTime(overlay.updatedAt)}
                    </TableCell>
                    <TableCell>
                      <RowActions
                        overlay={overlay}
                        readOnly={readOnly}
                        onDelete={() => setDeleting(overlay)}
                        onMove={
                          movable
                            ? {
                                up:
                                  place > 0
                                    ? () => move(overlay.id, place - 1)
                                    : undefined,
                                down:
                                  place < all.length - 1
                                    ? () => move(overlay.id, place + 1)
                                    : undefined,
                              }
                            : undefined
                        }
                      />
                    </TableCell>
                  </ClickableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </div>
      <DeleteOverlayDialog
        overlay={deleting}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}
