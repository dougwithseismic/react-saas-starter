/*
 * Admin → Media (PRD 75): every uploaded file, as a grid or a list. Drop
 * files anywhere on it (or use Upload); they show at once with progress.
 * Search, the kind, the folder, "missing alt text" and whether a file is in
 * use filter it; the open file and the view are in the URL. Files can be
 * ticked to delete or move several at once (PRD 131, bulk.tsx).
 */
import {
  formatBytes,
  isContentEditor,
  isReadOnly,
  type MediaAsset,
  type MediaKind,
  type MediaUsedFilter,
  mediaAccept,
  mediaBinDays,
  mediaKindLabels,
  mediaKinds,
} from "@repo/contracts";
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  createDataTableColumnHelper,
  DataTable,
  EmptyState,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import {
  HardDrive,
  Images,
  LayoutGrid,
  List,
  Trash2,
  Undo2,
  Upload,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { QueryError } from "../../components/query-state";
import { ListToolbar, Pager, withIds } from "../admin/list";
import type { MediaSearch } from "../admin/search";
import { sessionOptions } from "../auth/queries";
import { count } from "../experiments/queries";
import {
  BulkBar,
  EmptyBin,
  type MediaTicks,
  purgeNote,
  purgeNoteTitle,
  useRestoreFiles,
} from "./bulk";
import { MediaDetails } from "./details";
import { type MediaFilters, mediaListOptions, selectAllMedia } from "./queries";
import {
  AssetThumb,
  assetSummary,
  DropZone,
  FileButton,
  PendingItems,
  PendingTile,
  Tile,
  typeLabel,
} from "./tiles";
import { useUploads } from "./use-uploads";

const allFolders = "__all";
const noFolder = "__none";
const mediaCol = createDataTableColumnHelper<MediaAsset>();

// The bin is searched and filtered by kind only: a folder, missing alt text
// and whether a file is in use are the library's questions.
const filtersOf = (search: MediaSearch): MediaFilters =>
  search.bin
    ? { q: search.q, kind: search.kind, binned: true, page: search.page }
    : {
        q: search.q,
        kind: search.kind,
        folder: search.folder,
        missingAlt: search.missingAlt,
        used: search.used,
        page: search.page,
      };

export default function AdminMediaPage() {
  const search = useSearch({ from: "/admin/media" });
  const navigate = useNavigate({ from: "/admin/media" });
  const session = useQuery(sessionOptions);
  const role = session.data?.user.role;
  const readOnly = isReadOnly(role);
  // A content editor (PRD 83, part B) may upload and pick files, not move,
  // rename, bin or delete them: the server refuses those.
  const locked = readOnly || isContentEditor(role);
  const list = useQuery(mediaListOptions(filtersOf(search)));
  // The marks came from a reading of usage that was being replaced: ask
  // once more, shortly, for the new one.
  const behind = list.data?.usageBehind === true;
  const refetchList = list.refetch;
  useEffect(() => {
    if (!behind) return;
    const timer = setTimeout(() => void refetchList(), 1200);
    return () => clearTimeout(timer);
  }, [behind, refetchList]);
  // One binned file restored from its tile, without ticking it.
  const restoreOne = useRestoreFiles((gone) =>
    setTicks((current) => withIds(current, gone, false)),
  );
  // New files go in the folder on screen.
  const uploads = useUploads({ folder: search.folder || undefined });
  const view = search.view ?? "grid";
  const data = list.data;
  const filtered = Boolean(
    search.q ||
      search.kind ||
      search.folder !== undefined ||
      search.missingAlt ||
      search.used ||
      search.bin,
  );
  // The files ticked to act on together. A change of filter clears them,
  // however it changes (a click here, or Back to another filter): a delete
  // only ever takes files this list has shown.
  const [ticks, setTicks] = useState<MediaTicks>(new Set());
  const anchor = useRef<string | null>(null);
  const filterKey = JSON.stringify([
    search.q,
    search.kind,
    search.folder,
    search.missingAlt,
    search.used,
    search.bin,
  ]);
  const [tickedFor, setTickedFor] = useState(filterKey);
  if (tickedFor !== filterKey) {
    setTickedFor(filterKey);
    setTicks(new Set());
    anchor.current = null;
  }
  const tick = (id: string, range: boolean) => {
    const order = (data?.assets ?? []).map((asset) => asset.id);
    const from = anchor.current ? order.indexOf(anchor.current) : -1;
    const to = order.indexOf(id);
    anchor.current = id;
    setTicks(
      withIds(
        ticks,
        range && from !== -1 && to !== -1
          ? order.slice(Math.min(from, to), Math.max(from, to) + 1)
          : [id],
        !ticks.has(id),
      ),
    );
  };
  // Every file the filters show, on every page.
  const selectAll = useMutation({
    mutationFn: () => selectAllMedia(filtersOf(search)),
    onSuccess: ({ files, total }) => {
      setTicks(new Set(files.map((file) => file.id)));
      if (total > files.length)
        toast.message(
          `Selected the first ${count(files.length)} of ${count(total)} files`,
        );
    },
    onError: (error) => toast.error(error.message),
  });
  // Escape clears the ticks; ⌘/Ctrl+A ticks what the filters show. Not
  // while a field, a dialog or a menu has the keys.
  const keys = useRef({ clear: () => {}, all: () => {} });
  keys.current = {
    clear: () => setTicks(new Set()),
    all: () => selectAll.mutate(),
  };
  const ticked = ticks.size > 0;
  useEffect(() => {
    if (locked) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (
        target?.closest(
          "input, textarea, select, [contenteditable], [role=dialog], [role=alertdialog], [role=menu], [role=listbox]",
        ) ||
        document.querySelector("[role=dialog], [role=alertdialog]")
      )
        return;
      if (event.key === "Escape" && ticked) {
        event.preventDefault();
        keys.current.clear();
      } else if (
        event.key.toLowerCase() === "a" &&
        (event.metaKey || event.ctrlKey) &&
        !event.shiftKey &&
        !event.altKey
      ) {
        event.preventDefault();
        keys.current.all();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [locked, ticked]);
  const set = (change: Partial<MediaSearch>) =>
    void navigate({
      search: (prev) => ({ ...prev, page: undefined, ...change }),
    });
  const selected = data?.assets.find((asset) => asset.id === search.selected);
  const empty =
    data && data.assets.length === 0 && uploads.pending.length === 0;
  // In production, uploads wait for a bucket or a folder on a volume.
  const storageProblem =
    data && !data.storage.ready ? (data.storage.problem ?? "") : null;
  const canUpload = !readOnly && storageProblem === null;

  // biome-ignore lint/correctness/useExhaustiveDependencies: tick closes over current ticks & assets
  const listColumns = useMemo(
    () => [
      ...(!locked
        ? [
            mediaCol.display({
              id: "select",
              enableSorting: false,
              header: () => <span className="sr-only">Select</span>,
              cell: ({ row }) => {
                const asset = row.original;
                return (
                  <Checkbox
                    checked={ticks.has(asset.id)}
                    aria-label={`Select ${asset.filename}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      event.preventDefault();
                      tick(asset.id, event.shiftKey);
                    }}
                  />
                );
              },
            }),
          ]
        : []),
      mediaCol.display({
        id: "preview",
        enableSorting: false,
        header: () => <span className="sr-only">Preview</span>,
        cell: ({ row }) => (
          <AssetThumb asset={row.original} className="size-8 rounded-sm" />
        ),
      }),
      mediaCol.accessor("filename", {
        header: "Name",
        cell: ({ row }) => {
          const asset = row.original;
          return (
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="truncate font-[550] text-foreground">
                {asset.filename}
              </span>
              {asset.kind === "image" && !asset.alt && (
                <Badge variant="warning">No alt</Badge>
              )}
            </span>
          );
        },
      }),
      mediaCol.accessor((asset) => typeLabel(asset), {
        id: "type",
        header: "Type",
        cell: (info) => (
          <span className="text-(--fr-text-muted)">{info.getValue()}</span>
        ),
      }),
      mediaCol.accessor("bytes", {
        header: "Size",
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-(--fr-text-muted) tabular-nums">
            {assetSummary(row.original)}
          </span>
        ),
      }),
      mediaCol.accessor((asset) => asset.usedOn.length, {
        id: "usedOn",
        header: "Used on",
        cell: ({ row }) => {
          const asset = row.original;
          return (
            <span className="text-(--fr-text-muted)">
              {asset.usedOn.length === 0
                ? "—"
                : asset.usedOn.length === 1
                  ? asset.usedOn[0]?.title
                  : `${asset.usedOn.length} places`}
            </span>
          );
        },
      }),
      mediaCol.accessor("folder", {
        header: "Folder",
        cell: (info) => (
          <span className="text-(--fr-text-muted)">
            {info.getValue() || "—"}
          </span>
        ),
      }),
    ],
    [locked, ticks, data?.assets],
  );
  return (
    <div className="flex min-h-0 flex-1">
      <DropZone
        onFiles={uploads.add}
        disabled={!canUpload}
        className="relative flex min-w-0 flex-1 flex-col"
      >
        <ListToolbar
          title="Media"
          total={data?.total}
          search={search.q}
          searchLabel="Search files by name or alt text"
          onSearch={(q) => set({ q: q || undefined })}
          titleOnPhones={false}
        >
          <Segmented
            type="single"
            aria-label="View"
            value={view}
            className="w-auto max-sm:hidden"
            onValueChange={(value) =>
              value &&
              void navigate({
                search: (prev) => ({
                  ...prev,
                  view: value === "grid" ? undefined : "list",
                }),
              })
            }
          >
            <SegmentedItem value="grid" aria-label="Grid" className="px-2">
              <LayoutGrid />
            </SegmentedItem>
            <SegmentedItem value="list" aria-label="List" className="px-2">
              <List />
            </SegmentedItem>
          </Segmented>
          {canUpload && (
            <FileButton
              multiple
              accept={mediaAccept}
              inputLabel="Files to upload"
              onFiles={uploads.add}
            >
              <Upload />
              Upload
            </FileButton>
          )}
        </ListToolbar>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-border border-b px-2.5 py-2">
          <Segmented
            type="single"
            aria-label="Kind"
            value={search.kind ?? "all"}
            className="w-auto"
            onValueChange={(value) =>
              value &&
              set({
                kind: value === "all" ? undefined : (value as MediaKind),
              })
            }
          >
            <SegmentedItem
              value="all"
              className="flex-none whitespace-nowrap px-2.5"
            >
              All
              {/* The counts are the library's, so the bin shows none. */}
              {!search.bin && (
                <span className="text-(--fr-text-muted) tabular-nums">
                  {data?.counts.all ?? ""}
                </span>
              )}
            </SegmentedItem>
            {mediaKinds
              .filter(
                (kind) =>
                  kind !== "other" &&
                  (search.bin ||
                    kind === search.kind ||
                    (data?.counts[kind] ?? 0) > 0),
              )
              .map((kind) => (
                <SegmentedItem
                  key={kind}
                  value={kind}
                  className="flex-none whitespace-nowrap px-2.5"
                >
                  {mediaKindLabels[kind]}
                  {!search.bin && (
                    <span className="text-(--fr-text-muted) tabular-nums">
                      {data?.counts[kind] ?? ""}
                    </span>
                  )}
                </SegmentedItem>
              ))}
          </Segmented>
          {!search.bin && (data?.counts.missingAlt || search.missingAlt) && (
            <Button
              variant={search.missingAlt ? "tinted" : "ghost"}
              aria-pressed={Boolean(search.missingAlt)}
              onClick={() =>
                set({ missingAlt: search.missingAlt ? undefined : true })
              }
            >
              Missing alt text
              <Badge variant="count">{data?.counts.missingAlt ?? 0}</Badge>
            </Button>
          )}
          {!search.bin && (
            <Segmented
              type="single"
              aria-label="Used"
              value={search.used ?? "all"}
              className="w-auto"
              onValueChange={(value) =>
                value &&
                set({
                  used:
                    value === "all" ? undefined : (value as MediaUsedFilter),
                })
              }
            >
              <SegmentedItem
                value="all"
                className="flex-none whitespace-nowrap px-2.5"
              >
                Any use
              </SegmentedItem>
              <SegmentedItem
                value="used"
                className="flex-none whitespace-nowrap px-2.5"
              >
                In use
              </SegmentedItem>
              <SegmentedItem
                value="unused"
                className="flex-none whitespace-nowrap px-2.5"
              >
                Unused
              </SegmentedItem>
            </Segmented>
          )}
          <div className="flex-1" />
          {(search.bin || (data?.counts.binned ?? 0) > 0) && (
            <Button
              variant={search.bin ? "tinted" : "ghost"}
              aria-pressed={Boolean(search.bin)}
              onClick={() =>
                // Into the bin with the search and the kind only; back out
                // to the library as it was left.
                set(
                  search.bin
                    ? { bin: undefined }
                    : {
                        bin: true,
                        used: undefined,
                        missingAlt: undefined,
                        folder: undefined,
                      },
                )
              }
            >
              <Trash2 />
              Bin
              <Badge variant="count">{data?.counts.binned ?? 0}</Badge>
            </Button>
          )}
          {!locked && (data?.total ?? 0) > 0 && (
            <Button
              variant="ghost"
              loading={selectAll.isPending}
              onClick={() => selectAll.mutate()}
            >
              Select all
              {filtered && data ? (
                <Badge variant="count">{count(data.total)}</Badge>
              ) : null}
            </Button>
          )}
          {!search.bin &&
          ((data?.folders.length ?? 0) > 0 || search.folder !== undefined) ? (
            <Select
              value={
                search.folder === undefined
                  ? allFolders
                  : search.folder === ""
                    ? noFolder
                    : search.folder
              }
              onValueChange={(value) =>
                set({
                  folder:
                    value === allFolders
                      ? undefined
                      : value === noFolder
                        ? ""
                        : value,
                })
              }
            >
              <SelectTrigger aria-label="Folder" className="w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={allFolders}>All folders</SelectItem>
                <SelectItem value={noFolder}>Not in a folder</SelectItem>
                {data?.folders
                  .filter((folder) => folder.name)
                  .map((folder) => (
                    <SelectItem key={folder.name} value={folder.name}>
                      {folder.name} ({folder.count})
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          ) : null}
        </div>
        {storageProblem !== null && !(empty && !filtered) && (
          <Alert
            tone="warning"
            title="Uploads are off: media storage needs setting up"
            className="m-2.5 mb-0 shrink-0"
            action={
              locked ? undefined : (
                <Button variant="secondary" asChild>
                  <Link to="/admin/setup">Open Setup</Link>
                </Button>
              )
            }
          >
            {storageProblem}
          </Alert>
        )}
        {search.bin && (
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-border border-b px-2.5 py-2">
            <p className="min-w-0 flex-1 basis-64 text-muted-foreground">
              Files in the bin still work wherever they're used. Each is removed{" "}
              {mediaBinDays} days after it was binned, unless you restore it or
              something is found using it.
            </p>
            {!locked && <EmptyBin binned={data?.counts.binned ?? 0} />}
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-auto">
          {list.isError ? (
            <div className="p-5">
              <QueryError error={list.error} retry={() => list.refetch()} />
            </div>
          ) : empty && storageProblem !== null && !filtered ? (
            <div className="p-5">
              <EmptyState
                icon={<HardDrive />}
                title="Media storage needs setting up"
                description={`Uploads are off until the server has somewhere lasting to keep them. ${storageProblem}`}
                action={
                  locked ? undefined : (
                    <Button variant="secondary" asChild>
                      <Link to="/admin/setup">Open Setup</Link>
                    </Button>
                  )
                }
              />
            </div>
          ) : empty ? (
            <div className="p-5">
              {filtered ? (
                <EmptyState
                  icon={<Images />}
                  title={
                    !search.bin
                      ? "No files match"
                      : search.q || search.kind
                        ? "Nothing in the bin matches"
                        : "Nothing in the bin"
                  }
                  description={
                    search.bin
                      ? "Files you delete several at a time come here for 30 days, and keep working until then."
                      : search.used === "unused"
                        ? "Every file these filters show is in use."
                        : "Try another search, kind or folder."
                  }
                  action={
                    <Button
                      variant="secondary"
                      onClick={() =>
                        void navigate({
                          search: (prev) => ({
                            view: prev.view,
                          }),
                        })
                      }
                    >
                      {search.bin ? "Back to the library" : "Clear filters"}
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  icon={<Images />}
                  title="No files yet"
                  description={`Drop images, PDFs or videos here, or upload them. Images up to ${formatBytes(data.limits.image)} get sizes for every screen; PDFs up to ${formatBytes(data.limits.document)}, video up to ${formatBytes(data.limits.video)}.`}
                  action={
                    readOnly ? undefined : (
                      <FileButton
                        multiple
                        accept={mediaAccept}
                        inputLabel="Upload your first files"
                        onFiles={uploads.add}
                      >
                        <Upload />
                        Upload files
                      </FileButton>
                    )
                  }
                />
              )}
            </div>
          ) : view === "grid" ? (
            <ul
              aria-label="Files"
              className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-1 p-2.5"
            >
              <PendingItems uploads={uploads} />
              {data?.assets.map((asset) => (
                <li key={asset.id} className="min-w-0">
                  <Tile
                    asset={asset}
                    selected={search.selected === asset.id}
                    onSelect={() =>
                      void navigate({
                        search: (prev) => ({ ...prev, selected: asset.id }),
                      })
                    }
                    note={
                      asset.deletedAt ? purgeNote(asset.deletedAt) : undefined
                    }
                    noteTitle={
                      asset.deletedAt
                        ? purgeNoteTitle(asset.deletedAt)
                        : undefined
                    }
                    action={
                      asset.deletedAt && !locked
                        ? {
                            label: "Restore",
                            icon: <Undo2 />,
                            onAction: () => restoreOne.mutate([asset.id]),
                          }
                        : undefined
                    }
                    ticked={ticks.has(asset.id)}
                    ticking={ticks.size > 0}
                    onTick={
                      locked ? undefined : (range) => tick(asset.id, range)
                    }
                  />
                </li>
              ))}
            </ul>
          ) : (
            <div className="grid gap-3 p-5 max-sm:p-3">
              {uploads.pending.length > 0 && (
                <div className="grid gap-1.5 rounded-lg border border-border bg-panel p-2.5">
                  {uploads.pending.map((upload) => (
                    <PendingTile
                      key={upload.key}
                      compact
                      upload={upload}
                      uploads={uploads}
                    />
                  ))}
                </div>
              )}
              <DataTable
                data={data?.assets ?? []}
                columns={listColumns}
                getRowId={(asset) => asset.id}
                ariaLabel="Files"
                loading={list.isPending || list.isFetching}
                manualPagination={
                  data
                    ? {
                        page: data.page,
                        total: data.total,
                        pageSize: data.pageSize,
                        onPageChange: (page) =>
                          void navigate({
                            search: (prev) => ({ ...prev, page }),
                          }),
                      }
                    : undefined
                }
                onRowClick={(asset) =>
                  void navigate({
                    search: (prev) => ({ ...prev, selected: asset.id }),
                  })
                }
                isRowSelected={(asset) => search.selected === asset.id}
              />
            </div>
          )}
        </div>
        {!locked && (
          <BulkBar
            bin={Boolean(search.bin)}
            ticks={ticks}
            folders={
              data?.folders.map((folder) => folder.name).filter(Boolean) ?? []
            }
            onTicks={setTicks}
            onDeleted={(ids) => {
              if (search.selected && ids.includes(search.selected))
                void navigate({
                  search: (prev) => ({ ...prev, selected: undefined }),
                });
            }}
          />
        )}
        {view === "grid" && data && (
          <Pager
            page={data.page}
            pageSize={data.pageSize}
            total={data.total}
            onPage={(page) =>
              void navigate({ search: (prev) => ({ ...prev, page }) })
            }
          />
        )}
      </DropZone>
      {search.selected && (
        <MediaDetails
          key={search.selected}
          id={search.selected}
          placeholder={selected}
          folders={
            data?.folders.map((folder) => folder.name).filter(Boolean) ?? []
          }
          readOnly={locked}
          storageReady={storageProblem === null}
          onClose={() =>
            void navigate({
              search: (prev) => ({ ...prev, selected: undefined }),
            })
          }
        />
      )}
    </div>
  );
}
