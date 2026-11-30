/*
 * Admin → Overlays (PRD 79, part C; PRD 88): every modal, slide-in,
 * banner, corner card and full-screen takeover, what opens it and how
 * often, most recently edited first. Each opens in the page editor; a row's
 * menu copies the link that opens it, publishes (after the same checks as
 * the editor), unpublishes or deletes it. Viewers read the list.
 */
import {
  isReadOnly,
  type OverlaySettings,
  type OverlaySummary,
  overlayCapLabels,
  overlayHref,
  overlayKindLabels,
  overlayPositionLabels,
  overlaySettingsSchema,
  overlayTriggerSummary,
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
  Copy,
  EyeOff,
  MoreHorizontal,
  PanelsTopLeft,
  Pencil,
  Plus,
  Send,
  Trash2,
} from "lucide-react";
import { type SyntheticEvent, useEffect, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post, remove } from "../../lib/api";
import { relativeTime } from "../account/shared";
import { sessionOptions } from "../auth/queries";
import { formsQueryKey } from "../forms/api";
import { ClickableRow, EmptyRow, ListToolbar } from "./list";
import { usePublishChecks } from "./publish-checks";
import { adminKey, overlaysOptions, pageOptions, pagesKey } from "./queries";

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
      {!readOnly && <NewOverlayButton />}
    </div>
  );
}

/** "Every page", "3 pages", "Every page but 2". */
function pagesSummary({ pages }: OverlaySettings) {
  const count = (n: number) => `${n} ${n === 1 ? "page" : "pages"}`;
  const shown =
    pages.show === "all" ? "Every page" : count(pages.include.length);
  return pages.exclude.length ? `${shown} but ${pages.exclude.length}` : shown;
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
}: {
  overlay: OverlaySummary;
  readOnly: boolean;
  onDelete: () => void;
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
  const all = query.data?.overlays ?? [];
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
        {!readOnly && <NewOverlayButton />}
      </ListToolbar>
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
                <EmptyRow columns={7}>No overlays match.</EmptyRow>
              )}
              {overlays.map((overlay) => {
                const settings = overlay.settings;
                return (
                  <ClickableRow
                    key={overlay.id}
                    aria-label={`Edit ${overlay.title}`}
                    onActivate={() => open(overlay)}
                  >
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
                            {pagesSummary(settings)}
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
