/*
 * Several library files at once (PRD 131): the bar that shows while files
 * are ticked, with Delete, Move to folder and Clear, the folder dialog and
 * the report after a delete. A delete moves what nothing uses to the bin,
 * where it keeps working for 30 days, and keeps the rest in the library (in
 * use, or uploaded in the last day); the server decides which at the time.
 * It's asked first what it would do, for the question, and the report says
 * why each kept file was kept. In the bin, the bar restores.
 */
import {
  type MediaBinEmptyResult,
  type MediaBulkDeleteCheck,
  type MediaBulkDeleteResult,
  mediaBinDays,
  mediaBinEmptyResultSchema,
  mediaBulkDeleteCheckSchema,
  mediaBulkDeleteResultSchema,
  mediaBulkLimit,
  mediaBulkMoveResultSchema,
  mediaBulkRestoreResultSchema,
  mediaLimits,
  mediaPurgeAt,
} from "@repo/contracts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
  ConfirmAction,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  FloatingToolbar,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Clock, FolderInput, Trash2, Undo2, X } from "lucide-react";
import { type FormEvent, useState } from "react";
import { post } from "../../lib/api";
import { count, plural } from "../experiments/queries";
import { mediaKey, refreshMedia } from "./queries";
import { UsageList } from "./usage";

/** The ticked files, by id. */
export type MediaTicks = ReadonlySet<string>;

/** How many kept files a report names before it counts the rest. */
const listed = 30;
const none: MediaBulkDeleteResult = { deleted: [], kept: [], missing: [] };

/** The day a file binned then leaves for good: "5 January". */
export const purgeDate = (deletedAt: string) =>
  mediaPurgeAt(deletedAt).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
  });
/**
 * Under a binned file's name: when it goes, in the future tense ("Removed
 * 5 Jan" read as already gone) and short enough for a tile.
 */
export const purgeNote = (deletedAt: string) =>
  `Will be removed ${mediaPurgeAt(deletedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`;
/** The same, in full, for a hover. */
export const purgeNoteTitle = (deletedAt: string) =>
  `It will be removed for good on ${purgeDate(deletedAt)}, 30 days after it was binned, unless you restore it first. If something is using it on that day, it isn't removed: it's put back in the library instead.`;

/** Restores binned files, each with the companions binned with it. */
export function useRestoreFiles(onRestored?: (ids: string[]) => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) =>
      inBatches(ids, (batch) =>
        post("/api/admin/media/bulk/restore", mediaBulkRestoreResultSchema, {
          ids: batch,
        }),
      ),
    onSuccess: ({ parts, error }) => {
      const restored = parts.flatMap((part) => part.restored);
      void queryClient.invalidateQueries({ queryKey: mediaKey });
      onRestored?.([...restored, ...parts.flatMap((part) => part.missing)]);
      if (error) toast.error(error.message);
      // Their companions came back too, and count.
      if (restored.length)
        toast.success(`${plural(restored.length, "file")} restored`);
    },
    onError: (error) => toast.error(error.message),
  });
}

/**
 * What a delete of the ticked files will do, said before it's confirmed,
 * from what the server answered (it knows a poster goes with its video).
 */
export function deleteWarning({
  deletable,
  inUse,
  recent,
}: MediaBulkDeleteCheck) {
  const one = deletable === 1;
  const kept = inUse + recent;
  if (kept === 0)
    return `${one ? "It goes" : "They go"} to the bin and ${one ? "keeps" : "keep"} working for ${mediaBinDays} days, then ${one ? "it's" : "they're"} removed. Restore ${one ? "it" : "them"} from the Bin before then.`;
  const why = [
    inUse ? `${count(inUse)} ${inUse === 1 ? "is" : "are"} in use` : "",
    recent
      ? `${count(recent)} ${recent === 1 ? "was" : "were"} uploaded in the last day`
      : "",
  ].filter(Boolean);
  const keeping =
    why.length === 1
      ? `${why[0]} and will be kept.`
      : `${why.join(" and ")}, so they'll be kept.`;
  if (deletable === 0)
    return `${keeping} Nothing goes to the bin. You'll see why each was kept.`;
  return `${keeping} The other ${one ? "one goes" : `${count(deletable)} go`} to the bin and ${one ? "keeps" : "keep"} working for ${mediaBinDays} days, then ${one ? "it's" : "they're"} removed.`;
}

// In the requests the server takes (one, up to 2,000 files). When one
// fails, what the earlier ones did is still returned, with the error.
async function inBatches<T>(
  ids: string[],
  send: (ids: string[]) => Promise<T>,
) {
  const parts: T[] = [];
  for (let at = 0; at < ids.length; at += mediaBulkLimit)
    try {
      parts.push(await send(ids.slice(at, at + mediaBulkLimit)));
    } catch (error) {
      return { parts, error: error as Error };
    }
  return { parts, error: null };
}

const noFolder = "__none";
const newFolder = "__new";

function MoveFilesDialog({
  ids,
  folders,
  onClose,
  onMoved,
}: {
  ids: string[];
  folders: string[];
  onClose: () => void;
  /** The files that moved. */
  onMoved: (ids: string[]) => void;
}) {
  const queryClient = useQueryClient();
  const [choice, setChoice] = useState(folders.length ? "" : newFolder);
  const [name, setName] = useState("");
  const typed = name.trim();
  const target =
    choice === newFolder ? typed : choice === noFolder ? "" : choice;
  const problem =
    choice === newFolder && typed.includes("/")
      ? "Folder names can't contain slashes"
      : null;
  const ready =
    Boolean(choice) && !problem && (choice !== newFolder || Boolean(typed));
  const move = useMutation({
    mutationFn: () =>
      inBatches(ids, (batch) =>
        post("/api/admin/media/bulk/move", mediaBulkMoveResultSchema, {
          ids: batch,
          folder: target,
        }),
      ),
    onSuccess: ({ parts, error }) => {
      const moved = parts.flatMap((part) => part.moved);
      void queryClient.invalidateQueries({ queryKey: mediaKey });
      const done = target
        ? `${plural(moved.length, "file")} moved to ${target}`
        : `${plural(moved.length, "file")} taken out of ${moved.length === 1 ? "its folder" : "their folders"}`;
      if (error) {
        // The files that did move come off the selection.
        onMoved(moved);
        toast.error(`${error.message} ${done}; the rest weren't.`);
        return;
      }
      toast.success(done);
      onMoved(ids);
      onClose();
    },
    onError: (error) => toast.error(error.message),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (ready && !move.isPending) move.mutate();
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form className="grid gap-4" onSubmit={submit}>
          <div className="grid gap-1">
            <DialogTitle>Move {plural(ids.length, "file")}</DialogTitle>
            <DialogDescription>
              Folders only sort the library. A file's address and the pages
              using it stay as they are.
            </DialogDescription>
          </div>
          <Field label="Folder">
            <Select value={choice} onValueChange={setChoice}>
              <SelectTrigger aria-label="Folder">
                <SelectValue placeholder="Choose a folder" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={noFolder}>No folder</SelectItem>
                {folders.map((folder) => (
                  <SelectItem key={folder} value={folder}>
                    {folder}
                  </SelectItem>
                ))}
                <SelectItem value={newFolder}>New folder…</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          {choice === newFolder && (
            <Field label="New folder" error={problem ?? undefined}>
              <Input
                autoFocus
                value={name}
                maxLength={mediaLimits.folder}
                placeholder="Team photos"
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
          )}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={move.isPending || !ready}>
              Move
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * What a bulk delete did: how many went, and each kept file with why: the
 * places it's used, or that it was uploaded in the last day.
 */
function DeleteReport({
  result,
  error,
  onClose,
}: {
  result: MediaBulkDeleteResult;
  /** A request failed part-way: what's here happened before it. */
  error: string | null;
  onClose: () => void;
}) {
  const { deleted, kept } = result;
  const used = kept.filter((file) => file.why === "used");
  const recent = kept.filter((file) => file.why === "recent");
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <div className="grid gap-1">
          <DialogTitle>
            {deleted.length
              ? `${plural(deleted.length, "file")} moved to the bin, ${count(kept.length)} kept`
              : `Nothing moved to the bin: ${plural(kept.length, "file")} kept`}
          </DialogTitle>
          <DialogDescription>
            {used.length > 0 &&
              `Take ${used.length === 1 ? "the file in use" : "each file in use"} off the places below, then delete ${used.length === 1 ? "it" : "them"} again. `}
            {recent.length > 0 &&
              "A file uploaded in the last day is kept, in case it's on a page that isn't saved yet."}
          </DialogDescription>
        </div>
        {error && (
          <p role="alert" className="text-destructive">
            {error} The rest of the selection wasn't touched.
          </p>
        )}
        <ul
          aria-label="Files kept"
          className="-mx-1 grid max-h-[50vh] gap-3 overflow-y-auto px-1"
        >
          {used.slice(0, listed).map((file) => (
            <li key={file.id} className="grid gap-1">
              <span className="truncate font-[550] text-foreground">
                {file.filename}
              </span>
              <UsageList
                label={`Where ${file.filename} is used`}
                usages={file.usedOn}
              />
            </li>
          ))}
          {used.length > listed && (
            <li className="text-muted-foreground">
              And {count(used.length - listed)} more in use. They're still
              ticked: the In use filter shows them all.
            </li>
          )}
          {recent.length > 0 && (
            <li className="grid gap-1">
              <span className="flex items-center gap-1.5 font-[550] text-foreground">
                <Clock className="size-3.5 shrink-0" aria-hidden />
                Uploaded in the last day
              </span>
              <span className="text-muted-foreground">
                {recent
                  .slice(0, listed)
                  .map((file) => file.filename)
                  .join(", ")}
                {recent.length > listed &&
                  ` and ${count(recent.length - listed)} more`}
              </span>
            </li>
          )}
        </ul>
        <DialogFooter>
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The question before a delete. The server is asked what it would do with
 * these files, so the answer counts a poster that goes with its video and
 * the files kept for being new.
 */
function DeleteQuestion({
  ids,
  onClose,
  onConfirm,
}: {
  ids: string[];
  onClose: () => void;
  onConfirm: () => void;
}) {
  const check = useQuery({
    queryKey: [...mediaKey, "bulk-check", ids],
    queryFn: async (): Promise<MediaBulkDeleteCheck> => {
      const { parts, error } = await inBatches(ids, (batch) =>
        post("/api/admin/media/bulk/delete/check", mediaBulkDeleteCheckSchema, {
          ids: batch,
        }),
      );
      if (error) throw error;
      return parts.reduce(
        (sum, part) => ({
          deletable: sum.deletable + part.deletable,
          inUse: sum.inUse + part.inUse,
          recent: sum.recent + part.recent,
          missing: sum.missing + part.missing,
        }),
        { deletable: 0, inUse: 0, recent: 0, missing: 0 },
      );
    },
    // Asked each time the question opens.
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogTitle>
          Move {plural(ids.length, "file")} to the bin?
        </AlertDialogTitle>
        <AlertDialogDescription>
          {check.data
            ? deleteWarning(check.data)
            : check.isError
              ? `Couldn't check where these files are used, so nothing can go to the bin yet. ${check.error.message}`
              : "Checking where these files are used…"}
        </AlertDialogDescription>
        <div className="flex justify-end gap-2.5">
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction disabled={!check.data} onClick={onConfirm}>
            {check.data?.deletable === 0 ? "See why" : "Move to bin"}
          </AlertDialogAction>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/**
 * The bar over the library while files are ticked. After a delete the kept
 * files stay ticked; after a move nothing is.
 */
export function BulkBar({
  ticks,
  folders,
  bin = false,
  onTicks,
  onDeleted,
}: {
  ticks: MediaTicks;
  folders: string[];
  /** The bin's own bar: Restore, and nothing else. */
  bin?: boolean;
  onTicks: (ticks: MediaTicks) => void;
  /** The files that went, for the page to close one it had open. */
  onDeleted: (ids: string[]) => void;
}) {
  const queryClient = useQueryClient();
  const [moving, setMoving] = useState(false);
  const [asking, setAsking] = useState(false);
  const [report, setReport] = useState<{
    result: MediaBulkDeleteResult;
    error: string | null;
  } | null>(null);
  const ids = [...ticks];
  const without = (gone: string[]) => {
    const left = new Set(ticks);
    for (const id of gone) left.delete(id);
    return left;
  };
  const destroy = useMutation({
    mutationFn: () =>
      inBatches(ids, (batch) =>
        post("/api/admin/media/bulk/delete", mediaBulkDeleteResultSchema, {
          ids: batch,
        }),
      ),
    onSuccess: ({ parts, error }) => {
      const result = parts.reduce(
        (sum, part) => ({
          deleted: [...sum.deleted, ...part.deleted],
          kept: [...sum.kept, ...part.kept],
          missing: [...sum.missing, ...part.missing],
        }),
        none,
      );
      const gone = [...result.deleted, ...result.missing];
      for (const id of gone)
        queryClient.removeQueries({ queryKey: [...mediaKey, "asset", id] });
      void refreshMedia(queryClient);
      onDeleted(gone);
      // What's left ticked: the files kept, and any a failed request never
      // reached.
      onTicks(without(gone));
      if (result.kept.length || (error && result.deleted.length))
        setReport({ result, error: error?.message ?? null });
      else if (error) toast.error(error.message);
      else
        toast.success(
          `${plural(result.deleted.length, "file")} moved to the bin`,
        );
    },
    onError: (error) => toast.error(error.message),
  });
  const restore = useRestoreFiles((gone) => {
    onTicks(without(gone));
    onDeleted(gone);
  });
  return (
    <>
      {ids.length > 0 && bin && (
        <FloatingToolbar
          aria-label="Selected files"
          className="bottom-14 max-w-[calc(100%-1.5rem)] gap-1.5 overflow-x-auto whitespace-nowrap rounded-lg bg-menu p-1.5 pl-3 shadow-menu"
        >
          <span className="mr-1 font-[550]" aria-live="polite">
            {count(ids.length)}
            <span className="max-sm:sr-only"> selected</span>
          </span>
          <Button
            size="sm"
            variant="secondary"
            loading={restore.isPending}
            onClick={() => restore.mutate(ids)}
          >
            <Undo2 className="size-3.5" />
            Restore
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Clear selection"
            onClick={() => onTicks(new Set())}
          >
            <X />
          </Button>
        </FloatingToolbar>
      )}
      {ids.length > 0 && !bin && (
        <FloatingToolbar
          aria-label="Selected files"
          className="bottom-14 max-w-[calc(100%-1.5rem)] gap-1.5 overflow-x-auto whitespace-nowrap rounded-lg bg-menu p-1.5 pl-3 shadow-menu"
        >
          <span className="mr-1 font-[550]" aria-live="polite">
            {count(ids.length)}
            <span className="max-sm:sr-only"> selected</span>
          </span>
          <Button
            size="sm"
            variant="secondary"
            disabled={destroy.isPending}
            onClick={() => setMoving(true)}
          >
            <FolderInput className="size-3.5" />
            Move<span className="max-sm:sr-only"> to folder</span>
          </Button>
          <Button
            size="sm"
            variant="danger"
            loading={destroy.isPending}
            onClick={() => setAsking(true)}
          >
            <Trash2 className="size-3.5" />
            <span className="max-sm:sr-only">Delete</span>
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Clear selection"
            onClick={() => onTicks(new Set())}
          >
            <X />
          </Button>
        </FloatingToolbar>
      )}
      {asking && (
        <DeleteQuestion
          ids={ids}
          onClose={() => setAsking(false)}
          onConfirm={() => {
            setAsking(false);
            destroy.mutate();
          }}
        />
      )}
      {moving && (
        <MoveFilesDialog
          ids={ids}
          folders={folders}
          onClose={() => setMoving(false)}
          onMoved={(moved) => onTicks(without(moved))}
        />
      )}
      {report && (
        <DeleteReport
          result={report.result}
          error={report.error}
          onClose={() => setReport(null)}
        />
      )}
    </>
  );
}

/**
 * Empty the bin now (PRD 131, part B). Each file is checked as the purge
 * checks it: one that something uses isn't removed, it comes back to the
 * library. Asked for a hundred at a time until the bin is empty.
 */
export function EmptyBin({ binned }: { binned: number }) {
  const queryClient = useQueryClient();
  const empty = useMutation({
    mutationFn: async () => {
      let purged = 0;
      const restored: MediaBinEmptyResult["restored"] = [];
      const failed: NonNullable<MediaBinEmptyResult["failed"]> = [];
      for (;;) {
        const part = await post(
          "/api/admin/media/bin/empty",
          mediaBinEmptyResultSchema,
        );
        purged += part.purged;
        restored.push(...part.restored);
        // A file that fails is met again on the next request: say it once.
        for (const file of part.failed ?? [])
          if (!failed.some((each) => each.id === file.id)) failed.push(file);
        // Nothing went and nothing came back: stop rather than ask for
        // ever. What's left is said, and can be tried again.
        if (!part.left || (!part.purged && !part.restored.length))
          return { purged, restored, failed, left: part.left };
      }
    },
    onSuccess: ({ purged, restored, failed, left }) => {
      const names = (files: { filename: string }[]) =>
        `${files
          .slice(0, 3)
          .map((file) => file.filename)
          .join(", ")}${files.length > 3 ? "…" : ""}`;
      const said = [
        `${plural(purged, "file")} removed for good.`,
        restored.length
          ? `${plural(restored.length, "file")} ${restored.length === 1 ? "was" : "were"} in use and ${restored.length === 1 ? "is" : "are"} back in the library: ${names(restored)}.`
          : "",
        failed.length
          ? `${plural(failed.length, "file")} couldn't be removed and ${failed.length === 1 ? "is" : "are"} still in the bin: ${names(failed)}. ${failed[0]?.message ?? ""}`
          : "",
        // Waiting for a video that holds them, or for another try.
        left > failed.length
          ? `${plural(left - failed.length, "file")} still in the bin: empty it again to carry on.`
          : "",
      ]
        .filter(Boolean)
        .join(" ");
      // Not a success if something is stuck.
      if (failed.length || left) toast.warning(said);
      else toast.success(said);
    },
    onError: (error) => toast.error(error.message),
    onSettled: () => queryClient.invalidateQueries({ queryKey: mediaKey }),
  });
  return (
    <ConfirmAction
      size="sm"
      title={`Empty the bin of ${plural(binned, "file")}?`}
      description="They're removed for good, now rather than 30 days after they were binned, and their addresses stop working. Each is checked first: a file something uses isn't removed, and goes back to the library. This can't be undone."
      confirmLabel="Empty the bin"
      disabled={empty.isPending || binned === 0}
      onConfirm={() => empty.mutate()}
    >
      {empty.isPending ? "Emptying…" : "Empty the bin"}
    </ConfirmAction>
  );
}
