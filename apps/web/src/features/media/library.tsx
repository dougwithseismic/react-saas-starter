/*
 * Admin → Media (PRD 75): every uploaded file, as a grid or a list. Drop
 * files anywhere on it (or use Upload); they show at once with progress.
 * Search, the kind, the folder and "missing alt text" filter it; the open
 * file and the view are in the URL.
 */
import {
  formatBytes,
  isReadOnly,
  type MediaKind,
  mediaAccept,
  mediaKindLabels,
  mediaKinds,
} from "@repo/contracts";
import {
  Alert,
  Badge,
  Button,
  EmptyState,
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
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { HardDrive, Images, LayoutGrid, List, Upload } from "lucide-react";
import { QueryError } from "../../components/query-state";
import { ListToolbar, Pager, SelectableRow } from "../admin/list";
import type { MediaSearch } from "../admin/search";
import { sessionOptions } from "../auth/queries";
import { MediaDetails } from "./details";
import { type MediaFilters, mediaListOptions } from "./queries";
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

const filtersOf = (search: MediaSearch): MediaFilters => ({
  q: search.q,
  kind: search.kind,
  folder: search.folder,
  missingAlt: search.missingAlt,
  page: search.page,
});

export default function AdminMediaPage() {
  const search = useSearch({ from: "/admin/media" });
  const navigate = useNavigate({ from: "/admin/media" });
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  const list = useQuery(mediaListOptions(filtersOf(search)));
  // New files go in the folder on screen.
  const uploads = useUploads({ folder: search.folder || undefined });
  const view = search.view ?? "grid";
  const data = list.data;
  const filtered = Boolean(
    search.q || search.kind || search.folder !== undefined || search.missingAlt,
  );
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
  return (
    <div className="flex min-h-0 flex-1">
      <DropZone
        onFiles={uploads.add}
        disabled={!canUpload}
        className="flex min-w-0 flex-1 flex-col"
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
              <span className="text-(--fr-text-muted) tabular-nums">
                {data?.counts.all ?? ""}
              </span>
            </SegmentedItem>
            {mediaKinds
              .filter(
                (kind) =>
                  kind !== "other" &&
                  (kind === search.kind || (data?.counts[kind] ?? 0) > 0),
              )
              .map((kind) => (
                <SegmentedItem
                  key={kind}
                  value={kind}
                  className="flex-none whitespace-nowrap px-2.5"
                >
                  {mediaKindLabels[kind]}
                  <span className="text-(--fr-text-muted) tabular-nums">
                    {data?.counts[kind] ?? ""}
                  </span>
                </SegmentedItem>
              ))}
          </Segmented>
          {(data?.counts.missingAlt || search.missingAlt) && (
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
          <div className="flex-1" />
          {(data?.folders.length ?? 0) > 0 || search.folder !== undefined ? (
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
              readOnly ? undefined : (
                <Button variant="secondary" asChild>
                  <Link to="/admin/setup">Open Setup</Link>
                </Button>
              )
            }
          >
            {storageProblem}
          </Alert>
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
                  readOnly ? undefined : (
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
                  title="No files match"
                  description="Try another search, kind or folder."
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
                      Clear filters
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
                  />
                </li>
              ))}
            </ul>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12">
                    <span className="sr-only">Preview</span>
                  </TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead className="max-md:hidden">Size</TableHead>
                  <TableHead className="max-md:hidden">Used on</TableHead>
                  <TableHead className="max-md:hidden">Folder</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {uploads.pending.map((upload) => (
                  <TableRow key={upload.key}>
                    <TableCell colSpan={6}>
                      <PendingTile compact upload={upload} uploads={uploads} />
                    </TableCell>
                  </TableRow>
                ))}
                {data?.assets.map((asset) => (
                  <SelectableRow
                    key={asset.id}
                    selected={search.selected === asset.id}
                    onSelect={() =>
                      void navigate({
                        search: (prev) => ({ ...prev, selected: asset.id }),
                      })
                    }
                  >
                    <TableCell>
                      <AssetThumb asset={asset} className="size-8 rounded-sm" />
                    </TableCell>
                    <TableCell>
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate">{asset.filename}</span>
                        {asset.kind === "image" && !asset.alt && (
                          <Badge variant="warning">No alt</Badge>
                        )}
                      </span>
                    </TableCell>
                    <TableCell>{typeLabel(asset)}</TableCell>
                    <TableCell className="max-md:hidden">
                      {assetSummary(asset)}
                    </TableCell>
                    <TableCell className="max-md:hidden">
                      {asset.usedOn.length === 0
                        ? "—"
                        : asset.usedOn.length === 1
                          ? asset.usedOn[0]?.title
                          : `${asset.usedOn.length} places`}
                    </TableCell>
                    <TableCell className="max-md:hidden">
                      {asset.folder || "—"}
                    </TableCell>
                  </SelectableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
        {data && (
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
          readOnly={readOnly}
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
