/*
 * What an admin does with an overlay, from its card in Admin → Overlays and
 * from its results page (PRD 79, part C; PRD 88): edit, copy its link,
 * pause and resume it on the live site, duplicate it, change its link name,
 * test it against a new version, publish, unpublish and delete it. Viewers
 * get the reading part only: edit (read-only), results and the link.
 */
import {
  isPopupKind,
  type OverlayLinkedElsewhere,
  type OverlayPausedLinks,
  type OverlayRenameResult,
  type OverlayStatus,
  type OverlaySummary,
  overlayHref,
  overlayRenameInputSchema,
  overlayRenameResultSchema,
  overlaySettingsSchema,
  overlayStatusOf,
  overlaySummarySchema,
  overlayTestResultSchema,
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
  PrefixedInput,
  RadioCards,
  Spinner,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  Copy,
  CopyPlus,
  EyeOff,
  FlaskConical,
  Link2,
  MoreHorizontal,
  Pause,
  Pencil,
  Play,
  Send,
  Trash2,
} from "lucide-react";
import { type SyntheticEvent, useEffect, useId, useRef, useState } from "react";
import { post, remove } from "../../lib/api";
import { formsQueryKey } from "../forms/api";
import { usePublishChecks } from "./publish-checks";
import {
  adminKey,
  overlayLinksOptions,
  pageOptions,
  pagesKey,
} from "./queries";

/** Each status's badge, on the cards and the results page. */
export const overlayStatusBadge: Record<
  OverlayStatus,
  "tint" | "neutral" | "warning" | "outline"
> = {
  live: "tint",
  scheduled: "outline",
  paused: "warning",
  draft: "neutral",
};

const stop = (event: SyntheticEvent) => event.stopPropagation();
const overlayPath = (id: string) =>
  `/api/admin/overlays/${encodeURIComponent(id)}`;

/** Copies the link that opens an overlay, for a button on any page. */
export function copyOverlayLink(name: string) {
  void navigator.clipboard
    .writeText(overlayHref(name))
    .then(() => toast.success(`Copied ${overlayHref(name)}`))
    .catch(() => toast.error("Couldn't copy the link"));
}

/** Resumes a paused overlay: it opens as published again, at once. */
function useResume(overlay: OverlaySummary) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      post(`${overlayPath(overlay.id)}/resume`, overlaySummarySchema),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: adminKey });
      toast.success(`Resumed ${overlay.title}: it opens as published again`);
    },
    onError: (error) => toast.error(error.message),
  });
}

/** Pause: what opens it by itself stops on the live site, without a publish. */
function PauseDialog({
  overlay,
  open,
  onClose,
}: {
  overlay: OverlaySummary;
  open: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  // In place (PRD 95), nothing links to it: pausing takes it off its pages.
  const inPlace = overlay.settings?.kind === "inline";
  const [links, setLinks] = useState<OverlayPausedLinks>("open");
  useEffect(() => {
    if (open) setLinks("open");
  }, [open]);
  const pause = useMutation({
    mutationFn: () =>
      post(`${overlayPath(overlay.id)}/pause`, overlaySummarySchema, {
        links,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: adminKey });
      toast.success(
        inPlace
          ? `Paused ${overlay.title}. It's off its pages until you resume it.`
          : links === "open"
            ? `Paused ${overlay.title}. Links to it still open it.`
            : `Paused ${overlay.title}. Nothing opens it until you resume it.`,
      );
      onClose();
    },
    onError: (error) => toast.error(error.message),
  });
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="grid gap-4">
        <div className="grid gap-1.5 pr-6">
          <DialogTitle>Pause “{overlay.title}”?</DialogTitle>
          <DialogDescription>
            {inPlace
              ? "It comes off its pages straight away. It stays published: Resume brings it back as it was."
              : "It stops opening by itself on your site straight away, and its teaser goes too. It stays published: Resume brings it back as it was."}
          </DialogDescription>
        </div>
        {!inPlace && (
          <RadioCards
            aria-label="While it's paused"
            columns={1}
            value={links}
            onValueChange={(value) => setLinks(value as OverlayPausedLinks)}
            options={[
              {
                value: "open",
                label: "Links still open it",
                description: `Buttons and links to ${overlayHref(overlay.name)} open it as usual.`,
              },
              {
                value: "off",
                label: "Nothing opens it",
                description: "Links to it do nothing until you resume it.",
              },
            ]}
          />
        )}
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => pause.mutate()}
            disabled={pause.isPending}
            aria-busy={pause.isPending || undefined}
          >
            {pause.isPending && <Spinner />}
            Pause overlay
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The pages and parts that link to it, for the rename dialog. */
function Linkers({ overlayId }: { overlayId: string }) {
  const linkers = useQuery(overlayLinksOptions(overlayId));
  if (linkers.isPending)
    return (
      <p className="flex items-center gap-2 text-muted-foreground">
        <Spinner /> Finding the pages that link to it…
      </p>
    );
  if (linkers.isError)
    return (
      <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
        Couldn't find what links to it: {linkers.error.message}
        <Button
          size="sm"
          variant="secondary"
          onClick={() => void linkers.refetch()}
        >
          Try again
        </Button>
      </div>
    );
  const { pages, elsewhere } = linkers.data;
  if (!pages.length && !elsewhere.length)
    return (
      <p className="text-muted-foreground">
        No page links to it yet, so nothing else changes.
      </p>
    );
  return (
    <div className="grid gap-3">
      {pages.length > 0 && (
        <div className="grid gap-1.5">
          <p className="text-muted-foreground">
            {pages.length === 1
              ? "This links to it, and its draft will use the new name:"
              : `These ${pages.length} link to it, and their drafts will use the new name:`}
          </p>
          <ul
            aria-label="Linked from"
            className="grid max-h-40 gap-1 overflow-auto rounded-md border border-(--fr-card-border) p-2"
          >
            {pages.map((page) => (
              <li key={page.id} className="flex min-w-0 items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-foreground">
                  {page.title}
                  {page.path && (
                    <span className="ml-1.5 font-mono text-(--fr-text-muted) text-[11px]">
                      {page.path}
                    </span>
                  )}
                </span>
                {page.live && <Badge variant="tint">Live</Badge>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {elsewhere.length > 0 && (
        <div className="grid gap-1.5">
          <p className="text-muted-foreground">
            {elsewhere.length === 1
              ? "This shows to visitors without publishing, so it uses the new name at once:"
              : `These ${elsewhere.length} show to visitors without publishing, so they use the new name at once:`}
          </p>
          <ElsewhereList label="Tests and audiences" items={elsewhere} />
        </div>
      )}
    </div>
  );
}

/** Page tests and audiences' content that link to it. */
function ElsewhereList({
  label,
  items,
}: {
  label: string;
  items: OverlayLinkedElsewhere[];
}) {
  return (
    <ul
      aria-label={label}
      className="grid max-h-40 gap-1 overflow-auto rounded-md border border-(--fr-card-border) p-2"
    >
      {items.map((item) => (
        <li
          key={`${item.kind}-${item.id}-${item.title}`}
          className="flex min-w-0 items-center gap-2"
        >
          <span className="min-w-0 flex-1 truncate text-foreground">
            {item.title}
          </span>
          <Badge variant="neutral">
            {item.kind === "test" ? "Test" : "Audience"}
          </Badge>
        </li>
      ))}
    </ul>
  );
}

/** Change the link name: every draft that links to it follows. */
function RenameDialog({
  overlay,
  open,
  onClose,
}: {
  overlay: OverlaySummary;
  open: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const id = useId();
  const [name, setName] = useState(overlay.name);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<OverlayRenameResult | null>(null);
  // Fresh each time it opens, but not when the list reloads with the new
  // name underneath its result.
  const current = useRef(overlay.name);
  current.current = overlay.name;
  useEffect(() => {
    if (!open) return;
    setName(current.current);
    setError(null);
    setDone(null);
  }, [open]);
  const rename = useMutation({
    mutationFn: (next: string) =>
      post(
        `${overlayPath(overlay.id)}/name`,
        overlayRenameResultSchema,
        { name: next },
        "PUT",
      ),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: adminKey });
      setDone(result);
    },
    onError: (failure) => setError(failure.message),
  });
  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    const parsed = overlayRenameInputSchema.safeParse({ name });
    if (!parsed.success)
      return setError(parsed.error.issues[0]?.message ?? "Check the name");
    if (parsed.data.name === overlay.name)
      return setError("That's its link name already");
    setError(null);
    rename.mutate(parsed.data.name);
  };
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="grid gap-4">
        {done ? (
          <>
            <div className="grid gap-1.5 pr-6">
              <DialogTitle>
                It opens with {overlayHref(done.overlay.name)} now
              </DialogTitle>
              <DialogDescription>
                {done.publish.length
                  ? "These are live with the old name. Publish them for visitors' links to open it again:"
                  : done.rewritten.length || done.relinked.length
                    ? "Everything that linked to it uses the new name."
                    : "Nothing else linked to it."}
              </DialogDescription>
            </div>
            {done.publish.length > 0 && (
              <ul aria-label="To publish" className="grid gap-1">
                {done.publish.map((page) => (
                  <li
                    key={`${page.id}-${page.title}`}
                    className="flex min-w-0 items-center gap-2"
                  >
                    <span className="min-w-0 flex-1 truncate text-foreground">
                      {page.title}
                    </span>
                    <Button size="sm" variant="secondary" asChild>
                      <Link
                        to="/admin/pages/$pageId/edit"
                        params={{ pageId: page.id }}
                      >
                        Open
                      </Link>
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {done.relinked.length > 0 && (
              <div className="grid gap-1.5">
                <p className="text-muted-foreground text-sm">
                  {done.relinked.length === 1
                    ? "This test or audience uses the new name already:"
                    : `These ${done.relinked.length} tests and audiences use the new name already:`}
                </p>
                <ElsewhereList label="Relinked" items={done.relinked} />
              </div>
            )}
            <DialogFooter>
              <Button onClick={onClose}>Done</Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={submit} className="grid gap-4">
            <div className="grid gap-1.5 pr-6">
              <DialogTitle>Change the link name</DialogTitle>
              <DialogDescription>
                Buttons and links open “{overlay.title}” with{" "}
                {overlayHref(overlay.name)}. Lowercase letters, numbers and
                hyphens.
              </DialogDescription>
            </div>
            <Field label="Link name" htmlFor={id} error={error}>
              <PrefixedInput
                id={id}
                prefix="#overlay-"
                value={name}
                autoComplete="off"
                spellCheck={false}
                aria-invalid={!!error || undefined}
                onChange={(event) =>
                  setName(event.target.value.toLowerCase().replace(/\s+/g, "-"))
                }
              />
            </Field>
            {open && <Linkers overlayId={overlay.id} />}
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={onClose}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={rename.isPending}
                aria-busy={rename.isPending || undefined}
              >
                {rename.isPending && <Spinner />}
                Change link name
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Test it: its content becomes a split test with the overlay's own goal. */
function TestDialog({
  overlay,
  open,
  onClose,
}: {
  overlay: OverlaySummary;
  open: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const test = useMutation({
    mutationFn: () =>
      post(`${overlayPath(overlay.id)}/test`, overlayTestResultSchema),
    onSuccess: ({ experiment }) => {
      void queryClient.invalidateQueries({ queryKey: adminKey });
      queryClient.removeQueries({ queryKey: [...pagesKey, overlay.id] });
      onClose();
      toast.success(
        "Split test made. Change Variant B, publish the overlay, then start the test.",
        {
          action: {
            label: "Open test",
            onClick: () =>
              void navigate({
                to: "/admin/experiments/$experimentId",
                params: { experimentId: experiment.id },
              }),
          },
        },
      );
      void navigate({
        to: "/admin/pages/$pageId/edit",
        params: { pageId: overlay.id },
      });
    },
    onError: (error) => toast.error(error.message),
  });
  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && onClose()}>
      <AlertDialogContent>
        <AlertDialogTitle>
          Test “{overlay.title}” against a new version?
        </AlertDialogTitle>
        <AlertDialogDescription>
          Its layers become a split test: the version you have now, and Variant
          B, a copy for you to change. Its goal is “Acted on this overlay”.
          Visitors see no difference until you publish it and start the test.
        </AlertDialogDescription>
        <div className="flex justify-end gap-2.5">
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <Button
            onClick={() => test.mutate()}
            disabled={test.isPending}
            aria-busy={test.isPending || undefined}
          >
            {test.isPending && <Spinner />}
            Make split test
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function DeleteOverlayDialog({
  overlay,
  onClose,
  onDeleted,
}: {
  overlay: OverlaySummary | null;
  onClose: () => void;
  onDeleted?: () => void;
}) {
  const queryClient = useQueryClient();
  const destroy = useMutation({
    mutationFn: (id: string) =>
      remove(`/api/admin/pages/${encodeURIComponent(id)}`),
    onSuccess: (_, id) => {
      queryClient.removeQueries({ queryKey: [...pagesKey, id] });
      void queryClient.invalidateQueries({ queryKey: adminKey });
      toast.success("Overlay deleted");
      onDeleted?.();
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

/** Pause or Resume, as a button on its card or results page. */
export function PauseButton({ overlay }: { overlay: OverlaySummary }) {
  const [pausing, setPausing] = useState(false);
  const resume = useResume(overlay);
  const status = overlayStatusOf(overlay);
  // A paywall (PRD 94) shows wherever a lock asks for it: nothing to pause.
  if (overlay.settings?.kind === "paywall") return null;
  if (status === "paused")
    return (
      <Button
        size="sm"
        variant="secondary"
        onClick={() => resume.mutate()}
        disabled={resume.isPending}
        aria-label={`Resume ${overlay.title}`}
      >
        {resume.isPending ? <Spinner /> : <Play />}
        Resume
      </Button>
    );
  if (status !== "live") return null;
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        onClick={() => setPausing(true)}
        aria-label={`Pause ${overlay.title}`}
      >
        <Pause />
        Pause
      </Button>
      <PauseDialog
        overlay={overlay}
        open={pausing}
        onClose={() => setPausing(false)}
      />
    </>
  );
}

/** Its menu: everything else an admin does with it. */
export function OverlayActions({
  overlay,
  readOnly,
  onDelete,
  onMove,
  results = true,
}: {
  overlay: OverlaySummary;
  readOnly: boolean;
  onDelete: () => void;
  /** Moves it up or down the priority order; absent when it can't move. */
  onMove?: { up?: () => void; down?: () => void };
  /** Whether to offer its results page (not on that page itself). */
  results?: boolean;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<"pause" | "rename" | "test" | null>(
    null,
  );
  const close = () => setDialog(null);
  const path = `/api/admin/pages/${encodeURIComponent(overlay.id)}`;
  const status = overlayStatusOf(overlay);
  const resume = useResume(overlay);
  const unpublish = useMutation({
    mutationFn: () => post(`${path}/unpublish`, pageSchema),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: adminKey });
      toast.success(`Unpublished ${overlay.title}: visitors no longer see it`);
    },
    onError: (error) => toast.error(error.message),
  });
  const duplicate = useMutation({
    mutationFn: () =>
      post(`${overlayPath(overlay.id)}/duplicate`, overlaySummarySchema),
    onSuccess: (copy) => {
      void queryClient.invalidateQueries({ queryKey: adminKey });
      toast.success(`Made “${copy.title}” as a draft`, {
        action: {
          label: "Edit",
          onClick: () =>
            void navigate({
              to: "/admin/pages/$pageId/edit",
              params: { pageId: copy.id },
            }),
        },
      });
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
  const busy =
    publish.pending ||
    unpublish.isPending ||
    duplicate.isPending ||
    resume.isPending;
  const upToDate =
    overlay.status === "published" && !overlay.hasUnpublishedChanges;
  // A paywall (PRD 94) has no link and no pause: locks show it. One in
  // place (PRD 95) has no link either: its pages show it.
  const linkless = !!overlay.settings && !isPopupKind(overlay.settings.kind);
  const paywall = overlay.settings?.kind === "paywall";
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
        <DropdownMenuContent align="end" className="min-w-52" onClick={stop}>
          <DropdownMenuItem asChild>
            <Link
              to="/admin/pages/$pageId/edit"
              params={{ pageId: overlay.id }}
            >
              <Pencil />
              {readOnly ? "Open in the editor" : "Edit overlay"}
            </Link>
          </DropdownMenuItem>
          {results && (
            <DropdownMenuItem asChild>
              <Link
                to="/admin/overlays/$overlayId"
                params={{ overlayId: overlay.id }}
              >
                <BarChart3 />
                See results
              </Link>
            </DropdownMenuItem>
          )}
          {!linkless && (
            <DropdownMenuItem onSelect={() => copyOverlayLink(overlay.name)}>
              <Copy />
              Copy link to open it
            </DropdownMenuItem>
          )}
          {!readOnly && (
            <>
              <DropdownMenuSeparator />
              {status === "live" && !paywall && (
                <DropdownMenuItem onSelect={() => setDialog("pause")}>
                  <Pause />
                  Pause…
                </DropdownMenuItem>
              )}
              {status === "paused" && !paywall && (
                <DropdownMenuItem
                  disabled={busy}
                  onSelect={() => resume.mutate()}
                >
                  <Play />
                  Resume
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                disabled={busy}
                onSelect={() => duplicate.mutate()}
              >
                <CopyPlus />
                Duplicate
              </DropdownMenuItem>
              {!linkless && (
                <DropdownMenuItem onSelect={() => setDialog("rename")}>
                  <Link2 />
                  Change link name…
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={() => setDialog("test")}>
                <FlaskConical />
                Test it…
              </DropdownMenuItem>
            </>
          )}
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
          {!readOnly && (!upToDate || overlay.status === "published") && (
            <DropdownMenuSeparator />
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
      {!readOnly && (
        <>
          <PauseDialog
            overlay={overlay}
            open={dialog === "pause"}
            onClose={close}
          />
          <RenameDialog
            overlay={overlay}
            open={dialog === "rename"}
            onClose={close}
          />
          <TestDialog
            overlay={overlay}
            open={dialog === "test"}
            onClose={close}
          />
        </>
      )}
    </>
  );
}
