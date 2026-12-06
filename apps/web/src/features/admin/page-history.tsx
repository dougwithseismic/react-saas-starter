/*
 * A page's history (PRD 81, part A): every publish, newest first, with what
 * changed; one version opened beside the draft or the live page, its
 * changed blocks marked and its changed settings listed; and a restore
 * into the draft, never straight to live, with an undo. Opens over the
 * editor and over Admin → Pages; which version is open, what it's compared
 * with and the width are in the URL.
 */
import {
  componentIdsIn,
  isEmptyDiff,
  isPartSlug,
  type Page,
  type PageSummary,
  type PageVersion,
  type PageVersionSummary,
  pageSchema,
  pageVersionDiff,
  restoredPageSchema,
  type VersionBlockChange,
  type VersionDiff,
  type VersionField,
  type VersionSnapshot,
  versionFieldLabels,
  versionFieldValue,
  versionSide,
} from "@repo/contracts";
import {
  Badge,
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  PanelSection,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Segmented,
  SegmentedItem,
  Skeleton,
  Spinner,
  Tooltip,
  TooltipProvider,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { ArrowLeft, GitCompareArrows, History, RotateCcw } from "lucide-react";
import {
  type KeyboardEvent,
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { QueryError } from "../../components/query-state";
import { post } from "../../lib/api";
import { ApiError } from "../../lib/auth-client";
import { relativeTime } from "../account/shared";
import { comparePath } from "../design/compare/search";
import { layerIcon, layerLabel } from "../editor/icons";
import { viewports } from "../editor/viewports";
import { plural } from "../experiments/queries";
import { mediaKey } from "../media/queries";
import { noteRestoredMedia } from "../media/restored";
import {
  pageOptions,
  pagesKey,
  pageVersionOptions,
  pageVersionsOptions,
  pageVersionsPath,
} from "./queries";
import {
  closedHistory,
  type PageHistorySearch,
  type PagesSearch,
} from "./search";

const VersionPreviews = lazy(() => import("./page-history-preview"));

type HistoryView = Omit<PageHistorySearch, "history">;

/** A setting's name, as a list item starts: "Head code". */
const fieldName = (field: VersionField) => {
  const label = versionFieldLabels[field];
  return label.charAt(0).toUpperCase() + label.slice(1);
};

/** A setting as a person reads it. */
function fieldText(field: VersionField, value: string | boolean) {
  if (field === "noindex") return value ? "Asked to leave it out" : "Listed";
  if (field === "inSiteSearch") return value ? "Found" : "Left out";
  if (field === "shareImage") return value || "The site's image";
  if (field === "headCode") {
    const lines = String(value).split("\n").filter(Boolean).length;
    return lines ? `${plural(lines, "line")} of code` : "None";
  }
  return String(value) || "None";
}

const changeTone: Record<VersionBlockChange, string> = {
  added: "bg-success",
  removed: "bg-destructive",
  changed: "bg-warning",
  moved: "bg-tint",
};

/** The draft's content and settings, as a version keeps them. */
function snapshotOf(page: Page): VersionSnapshot {
  return {
    title: page.title,
    description: page.description,
    content: page.content,
    headCode: page.headCode,
    shareImage: page.shareImage,
    noindex: page.noindex,
    inSiteSearch: page.inSiteSearch,
  };
}

const dayFormat = new Intl.DateTimeFormat(undefined, {
  weekday: "long",
  month: "short",
  day: "numeric",
});
const timeFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

/** "Today", "Yesterday" or the date, for the list's day headings. */
function dayOf(iso: string) {
  const date = new Date(iso);
  const days = Math.round(
    (new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) /
      86_400_000,
  );
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return dayFormat.format(date);
}

/** A block's name and icon, from the content that holds it. */
function blockOf(content: Record<string, unknown> | undefined, id: string) {
  const node = content?.[id] as
    | {
        type?: { resolvedName?: string };
        displayName?: string;
        props?: Record<string, unknown>;
        custom?: Record<string, unknown>;
      }
    | undefined;
  const name = node?.type?.resolvedName ?? "Block";
  const data = {
    name,
    displayName: id === "ROOT" ? "Page" : (node?.displayName ?? name),
    props: node?.props ?? {},
    custom: node?.custom,
  };
  return { ...layerLabel(data), Icon: layerIcon(data) };
}

/**
 * Restores a version into the draft and offers to put the draft back. The
 * draft it replaces is kept for the undo, which is refused (CONFLICT) if the
 * draft changed again since. `beforeRestore` runs before either, so edits
 * still on their way (the editor's autosave) land first and are never lost
 * or raced.
 */
function useRestore(
  pageId: string,
  {
    beforeRestore,
    onRestored,
    onDone,
  }: {
    beforeRestore?: () => Promise<unknown>;
    onRestored?: (page: Page) => void;
    onDone: () => void;
  },
) {
  const queryClient = useQueryClient();
  const draftKey = pageOptions(pageId).queryKey;
  function apply(page: Page) {
    queryClient.setQueryData(draftKey, page);
    onRestored?.(page);
    void queryClient.invalidateQueries({ queryKey: pagesKey, exact: true });
  }
  async function undo(previous: Page, restored: Page) {
    try {
      await beforeRestore?.();
      apply(
        await post(
          `/api/admin/pages/${encodeURIComponent(pageId)}`,
          pageSchema,
          {
            ...snapshotOf(previous),
            baseUpdatedAt: restored.updatedAt,
          },
          "PATCH",
        ),
      );
      toast.success("Draft put back as it was");
    } catch (error) {
      toast.error(
        error instanceof ApiError && error.code === "CONFLICT"
          ? "The draft changed after the restore, so it wasn't put back."
          : error instanceof Error
            ? error.message
            : "The draft wasn't put back",
      );
    }
  }
  return useMutation({
    mutationFn: async (version: PageVersionSummary) => {
      await beforeRestore?.();
      const previous = queryClient.getQueryData(draftKey);
      // The page, and what became of the version's files (PRD 131).
      const { media, ...restored } = await post(
        `${pageVersionsPath(pageId)}/${encodeURIComponent(version.id)}/restore`,
        restoredPageSchema,
        { baseUpdatedAt: previous?.updatedAt },
      );
      return { previous, restored, version, media };
    },
    onSuccess: ({ previous, restored, version, media }) => {
      apply(restored);
      onDone();
      // Files replaced since, back from the bin, or deleted and missing.
      noteRestoredMedia(media);
      // A file that came back from the bin is in the library again.
      if (media?.unbinned.length)
        void queryClient.invalidateQueries({ queryKey: mediaKey });
      toast.success("Restored to draft — publish to make it live", {
        description: `Version ${version.number}, published ${relativeTime(version.createdAt)}${componentIdsIn(restored.content).size > 0 ? ". Its components show as they are now." : ""}`,
        duration: 10_000,
        ...(previous
          ? {
              action: {
                label: "Undo",
                onClick: () => void undo(previous, restored),
              },
            }
          : {}),
      });
    },
    onError: (error) => {
      // Saved elsewhere since: the draft on screen is stale.
      if (error instanceof ApiError && error.code === "CONFLICT")
        void queryClient.invalidateQueries({ queryKey: draftKey });
    },
  });
}

type HistoryProps = {
  pageId: string;
  view: HistoryView;
  onView: (view: HistoryView) => void;
  onClose: () => void;
  /** Runs before a restore or its undo: the editor saves its canvas first. */
  beforeRestore?: () => Promise<unknown>;
  /** The draft after a restore or its undo: the editor shows it. */
  onRestored?: (page: Page) => void;
  /** Why restoring waits (someone else is editing, PRD 83), if it does. */
  restoreBlocked?: string;
};

export function PageHistoryDialog({
  open,
  ...props
}: HistoryProps & { open: boolean }) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && props.onClose()}>
      <DialogContent className="inset-2 flex max-h-none w-auto translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden p-0 md:inset-5">
        {open && (
          <TooltipProvider delayDuration={400}>
            <HistoryBody {...props} />
          </TooltipProvider>
        )}
      </DialogContent>
    </Dialog>
  );
}

function HistoryBody({
  pageId,
  view,
  onView,
  onClose,
  beforeRestore,
  onRestored,
  restoreBlocked,
}: HistoryProps) {
  const queryClient = useQueryClient();
  const page = useQuery(pageOptions(pageId));
  const list = useQuery(pageVersionsOptions(pageId));
  const versions = list.data?.versions ?? [];
  const selected =
    versions.find((version) => version.id === view.version) ?? versions[0];
  const live = versions.find((version) => version.live);
  const against = view.against === "live" && live ? "live" : "draft";
  const device =
    viewports.find((item) => item.id === view.device) ?? viewports[0];
  const version = useQuery({
    ...pageVersionOptions(pageId, selected?.id ?? ""),
    enabled: !!selected,
  });
  const liveVersion = useQuery({
    ...pageVersionOptions(pageId, live?.id ?? ""),
    enabled: against === "live" && !!live,
  });
  const draft = useMemo(() => page.data && snapshotOf(page.data), [page.data]);
  const target = against === "live" ? liveVersion.data : draft;
  const diff = useMemo(
    () =>
      version.data && target ? pageVersionDiff(version.data, target) : null,
    [version.data, target],
  );
  const draftDiff = useMemo(
    () =>
      against === "draft"
        ? diff
        : version.data && draft
          ? pageVersionDiff(version.data, draft)
          : null,
    [against, diff, version.data, draft],
  );
  const marks = useMemo(
    () => new Map(diff?.blocks.map((block) => [block.id, block.change])),
    [diff],
  );
  // Narrow screens show the list or one version, and one preview at a time.
  const [shown, setShown] = useState<"left" | "right">("right");
  const [focus, setFocus] = useState<{ id: string; at: number } | null>(null);
  // A changed block, shown in the preview that has it.
  const focusBlock = (id: string, change: VersionBlockChange) => {
    setShown(change === "removed" ? "left" : "right");
    setFocus({ id, at: Date.now() });
  };
  const restore = useRestore(pageId, {
    beforeRestore,
    onRestored,
    onDone: onClose,
  });

  const select = (id: string) => onView({ ...view, version: id });
  const prefetch = (id: string) =>
    void queryClient.prefetchQuery(pageVersionOptions(pageId, id));
  const part = page.data ? isPartSlug(page.data.slug) : false;
  const targetName = against === "live" ? "the live page" : "the draft";
  // An instance is a reference: it comes back as its component is now.
  const holdsComponents = useMemo(
    () =>
      !!version.data &&
      componentIdsIn(
        version.data.content as Parameters<typeof componentIdsIn>[0],
      ).size > 0,
    [version.data],
  );
  const matchesDraft = !!draftDiff && isEmptyDiff(draftDiff);
  // A side that didn't load (a version pruned since, the network) says so.
  const failed = [version, against === "live" ? liveVersion : page].find(
    (query) => query.isError,
  );

  if (list.isError)
    return (
      <div className="grid flex-1 place-content-center p-5">
        <DialogTitle className="sr-only">History</DialogTitle>
        <QueryError error={list.error} retry={() => list.refetch()} />
      </div>
    );

  return (
    <>
      <header className="flex h-12 shrink-0 items-center gap-2 border-border border-b pr-12 pl-3">
        <History className="size-3.5 shrink-0 text-muted-foreground" />
        <DialogTitle className="shrink-0">History</DialogTitle>
        <DialogDescription className="min-w-0 truncate text-(--fr-text-muted)">
          {page.data?.title}
          {list.data && (
            <span className="max-sm:hidden">
              {" "}
              · Keeps the last {list.data.keep} publishes
            </span>
          )}
        </DialogDescription>
        <span className="flex-1" />
        {selected && (
          <Tooltip
            content={
              restoreBlocked ??
              (matchesDraft
                ? "The draft already matches this version"
                : `Copies this version into the draft. Visitors see it once you publish.${holdsComponents ? " Its components show as they are now, not as they were; a deleted one's come back as plain layers." : ""}`)
            }
          >
            {/* On phones, once a version is open. */}
            <span className={cn("flex", !view.version && "max-md:hidden")}>
              <Button
                disabled={
                  restore.isPending ||
                  !draftDiff ||
                  matchesDraft ||
                  !!restoreBlocked
                }
                onClick={() => restore.mutate(selected)}
              >
                {restore.isPending ? <Spinner /> : <RotateCcw />}
                {restore.isPending ? "Restoring…" : "Restore to draft"}
              </Button>
            </span>
          </Tooltip>
        )}
      </header>
      {restore.error && (
        <p
          role="alert"
          className="border-border border-b bg-(--fr-destructive-dimmed) px-3 py-1.5 text-destructive"
        >
          {restore.error.message}
        </p>
      )}
      <div className="flex min-h-0 flex-1">
        {(list.isPending || selected) && (
          <VersionList
            versions={versions}
            loading={list.isPending}
            selected={selected?.id}
            onSelect={select}
            onPrefetch={prefetch}
            className={cn(view.version && "max-md:hidden")}
          />
        )}
        {selected ? (
          <section
            aria-label={`Version ${selected.number} compared with ${targetName}`}
            className={cn(
              "flex min-w-0 flex-1 flex-col border-border md:border-l",
              !view.version && "max-md:hidden",
            )}
          >
            <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-2 border-border border-b px-3 py-1.5">
              <Button
                variant="ghost"
                size="icon"
                aria-label="All versions"
                className="md:hidden"
                onClick={() => onView({ ...view, version: undefined })}
              >
                <ArrowLeft />
              </Button>
              <span className="text-(--fr-text-muted) max-lg:hidden">
                Compare with
              </span>
              <Segmented
                type="single"
                aria-label="Compare with"
                value={against}
                onValueChange={(value) =>
                  value &&
                  onView({
                    ...view,
                    against: value === "live" ? "live" : undefined,
                  })
                }
                className="w-auto whitespace-nowrap"
              >
                <SegmentedItem value="draft" className="px-2.5">
                  Draft
                </SegmentedItem>
                <SegmentedItem
                  value="live"
                  className="px-2.5"
                  disabled={!live}
                  title={live ? undefined : "The page isn't published"}
                >
                  Live
                </SegmentedItem>
              </Segmented>
              <Segmented
                type="single"
                aria-label="Show"
                value={shown}
                onValueChange={(value) =>
                  value && setShown(value === "left" ? "left" : "right")
                }
                className="w-auto whitespace-nowrap md:hidden"
              >
                <SegmentedItem value="left" className="px-2.5">
                  V{selected.number}
                </SegmentedItem>
                <SegmentedItem value="right" className="px-2.5">
                  {against === "live" ? "Live" : "Draft"}
                </SegmentedItem>
              </Segmented>
              <span className="flex-1" />
              <Segmented
                type="single"
                aria-label="Width"
                value={device.id}
                onValueChange={(value: string) =>
                  value &&
                  onView({
                    ...view,
                    device:
                      value === "tablet" || value === "phone"
                        ? value
                        : undefined,
                  })
                }
                className="w-auto max-md:hidden"
              >
                {viewports.map((item) => (
                  <SegmentedItem
                    key={item.id}
                    value={item.id}
                    className="px-2"
                    aria-label={item.label}
                    title={`${item.label}, ${item.width} wide`}
                  >
                    <item.icon />
                  </SegmentedItem>
                ))}
              </Segmented>
              {/* Compare (PRD 110): the two drawn live, full window, as a
                  slider or an overlay too. */}
              <Tooltip
                content={`Compare version ${selected.number} with ${targetName}`}
              >
                <Button asChild variant="secondary">
                  <Link
                    to={comparePath}
                    search={{
                      page: pageId,
                      before: versionSide(selected.id),
                      after: against,
                      width: device.width,
                    }}
                  >
                    <GitCompareArrows />
                    Compare
                  </Link>
                </Button>
              </Tooltip>
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="secondary" className="xl:hidden">
                    {diff ? changeCount(diff) : "Changes"}
                  </Button>
                </PopoverTrigger>
                <PopoverContent
                  align="end"
                  className="max-h-[60vh] w-80 overflow-y-auto p-0"
                >
                  <ChangeList
                    diff={diff}
                    before={version.data}
                    after={target}
                    number={selected.number}
                    against={against}
                    onFocus={focusBlock}
                  />
                </PopoverContent>
              </Popover>
            </div>
            {failed?.error ? (
              <div className="grid flex-1 place-content-center bg-canvas p-5">
                <QueryError
                  error={failed.error}
                  retry={() => failed.refetch()}
                />
              </div>
            ) : (
              <div className="flex min-h-0 flex-1">
                <Suspense fallback={<div className="flex-1 bg-canvas" />}>
                  <VersionPreviews
                    left={{
                      key: selected.id,
                      content: version.data?.content,
                      label: (
                        <PaneLabel
                          name={`Version ${selected.number}`}
                          live={selected.live}
                          detail={relativeTime(selected.createdAt)}
                        />
                      ),
                    }}
                    right={{
                      key:
                        against === "live"
                          ? `live:${live?.id}`
                          : `draft:${page.data?.updatedAt}`,
                      content: target?.content,
                      label:
                        against === "live" ? (
                          <PaneLabel
                            name="Live"
                            detail={live ? `Version ${live.number}` : undefined}
                          />
                        ) : (
                          <PaneLabel
                            name="Draft"
                            detail={
                              page.data?.hasUnpublishedChanges
                                ? "Not published yet"
                                : "Same as live"
                            }
                          />
                        ),
                    }}
                    marks={marks}
                    width={device.width}
                    part={part}
                    shown={shown}
                    focus={focus}
                  />
                </Suspense>
                <aside
                  aria-label="Changes"
                  className="w-64 shrink-0 overflow-y-auto border-border border-l max-xl:hidden"
                >
                  <ChangeList
                    diff={diff}
                    before={version.data}
                    after={target}
                    number={selected.number}
                    against={against}
                    onFocus={focusBlock}
                  />
                </aside>
              </div>
            )}
          </section>
        ) : (
          !list.isPending && (
            <NoVersions published={page.data?.status === "published"} />
          )
        )}
      </div>
    </>
  );
}

function changeCount(diff: VersionDiff) {
  const total = diff.blocks.length + diff.fields.length;
  return total === 0 ? "No differences" : plural(total, "difference");
}

function PaneLabel({
  name,
  live,
  detail,
}: {
  name: string;
  live?: boolean;
  detail?: string;
}) {
  return (
    <>
      <span className="font-[550] text-foreground">{name}</span>
      {live && <Badge variant="success">Live</Badge>}
      {detail && (
        <span className="truncate text-(--fr-text-muted)">{detail}</span>
      )}
    </>
  );
}

function NoVersions({ published }: { published?: boolean }) {
  return (
    <div className="grid flex-1 place-content-center justify-items-center gap-1.5 p-6 text-center">
      <History className="mb-1 size-5 text-(--fr-text-muted)" />
      <p className="font-[550] text-foreground">
        {published ? "History starts with the next publish" : "No versions yet"}
      </p>
      <p className="max-w-[340px] text-muted-foreground leading-[1.6]">
        {published
          ? "This page went live before history was kept. Publish it again and what visitors see now becomes version 1, ready to restore."
          : "Each time you publish, the page is kept here as a version you can compare with the draft and restore."}
      </p>
    </div>
  );
}

function VersionList({
  versions,
  loading,
  selected,
  onSelect,
  onPrefetch,
  className,
}: {
  versions: PageVersionSummary[];
  loading: boolean;
  selected?: string;
  onSelect: (id: string) => void;
  onPrefetch: (id: string) => void;
  className?: string;
}) {
  const list = useRef<HTMLDivElement>(null);
  // Loads a version the pointer rests on, not every one it passes over.
  const hover = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(hover.current), []);
  // Arrow keys move through the versions, as in a list box.
  function onKeyDown(event: KeyboardEvent) {
    const index = versions.findIndex((version) => version.id === selected);
    const next =
      event.key === "ArrowDown"
        ? index + 1
        : event.key === "ArrowUp"
          ? index - 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? versions.length - 1
              : null;
    const version = next === null ? undefined : versions[next];
    if (next === null || !version) return;
    event.preventDefault();
    onSelect(version.id);
    // The one after it too, so holding the key keeps up.
    const after = versions[event.key === "ArrowUp" ? next - 1 : next + 1];
    if (after) onPrefetch(after.id);
    list.current
      ?.querySelector<HTMLElement>(`[data-version="${version.id}"]`)
      ?.focus();
  }
  let day = "";
  return (
    <nav
      aria-label="Versions"
      className={cn(
        "flex w-full shrink-0 flex-col overflow-y-auto md:w-64 xl:w-72",
        className,
      )}
    >
      {loading ? (
        <div className="grid gap-3 p-3" aria-hidden>
          {[0, 1, 2, 3].map((item) => (
            <Skeleton key={item} className="h-14" />
          ))}
        </div>
      ) : (
        <div
          ref={list}
          role="listbox"
          aria-label="Versions"
          tabIndex={-1}
          onKeyDown={onKeyDown}
          className="grid p-1.5"
        >
          {versions.map((version) => {
            const heading = dayOf(version.createdAt);
            const first = heading !== day;
            day = heading;
            const active = version.id === selected;
            return (
              <div key={version.id} className="grid">
                {first && (
                  <p
                    role="presentation"
                    className="px-2.5 pt-2.5 pb-1 text-[11px] text-(--fr-text-muted)"
                  >
                    {heading}
                  </p>
                )}
                <div
                  role="option"
                  data-version={version.id}
                  aria-selected={active}
                  tabIndex={active ? 0 : -1}
                  onClick={() => onSelect(version.id)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      onSelect(version.id);
                    }
                  }}
                  onPointerEnter={() => {
                    clearTimeout(hover.current);
                    hover.current = setTimeout(
                      () => onPrefetch(version.id),
                      150,
                    );
                  }}
                  onPointerLeave={() => clearTimeout(hover.current)}
                  onFocus={() => onPrefetch(version.id)}
                  className={cn(
                    "group relative grid cursor-default gap-0.5 rounded-lg py-2 pr-2.5 pl-7 outline-none hover:bg-(--fr-button-hover) focus-visible:ring-2 focus-visible:ring-ring",
                    active && "bg-tint-dimmed hover:bg-tint-dimmed",
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      "absolute top-3.5 left-2.5 size-2 rounded-full border border-(--fr-text-muted)",
                      version.live && "border-success bg-success",
                      active && !version.live && "border-tint bg-tint",
                    )}
                  />
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="font-[550] text-foreground">
                      Version {version.number}
                    </span>
                    {version.live && <Badge variant="success">Live</Badge>}
                    <time
                      dateTime={version.createdAt}
                      title={timeFormat.format(new Date(version.createdAt))}
                      className="ml-auto shrink-0 text-(--fr-text-muted)"
                    >
                      {relativeTime(version.createdAt)}
                    </time>
                  </span>
                  <span className="truncate text-muted-foreground">
                    {version.summary}
                  </span>
                  <span className="truncate text-(--fr-text-muted)">
                    {version.publishedBy?.name ??
                      (version.changes.baseline ? "Before history" : "Unknown")}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </nav>
  );
}

function ChangeList({
  diff,
  before,
  after,
  number,
  against,
  onFocus,
}: {
  diff: VersionDiff | null;
  before?: PageVersion;
  after?: Partial<VersionSnapshot>;
  /** The version's number, and what it's compared with. */
  number: number;
  against: "draft" | "live";
  onFocus: (id: string, change: VersionBlockChange) => void;
}) {
  if (!diff || !before || !after)
    return (
      <div className="grid gap-2.5 p-3" aria-hidden>
        <Skeleton className="h-5 w-1/2" />
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    );
  if (isEmptyDiff(diff))
    return (
      <div className="grid gap-1 p-4">
        <p className="font-[550] text-foreground">No differences</p>
        <p className="text-muted-foreground leading-[1.6]">
          {against === "draft"
            ? `The draft is the same as version ${number}.`
            : `Visitors see version ${number}.`}
        </p>
      </div>
    );
  const label: Record<VersionBlockChange, string> = {
    changed: "Changed",
    moved: "Moved",
    added: `Only in ${against}`,
    removed: `Only in version ${number}`,
  };
  // Files in this version that were replaced everywhere since (PRD 131):
  // the preview shows the old one, and a restore doesn't bring it back.
  const replaced = before.replacedSince ?? 0;
  return (
    <div className="grid pb-2">
      {replaced > 0 && (
        <p
          role="note"
          className="m-0 border-border border-b px-3 py-2 text-muted-foreground leading-[1.5]"
        >
          {plural(replaced, "file")} here {replaced === 1 ? "was" : "were"}{" "}
          replaced since; restoring keeps the{" "}
          {replaced === 1 ? "replacement" : "replacements"}.
        </p>
      )}
      {diff.fields.length > 0 && (
        <PanelSection title="Page settings" className="[&>div]:border-t-0">
          <ul className="m-0 grid list-none gap-2.5 px-3 pb-1">
            {diff.fields.map((field) => (
              <li key={field} className="grid gap-0.5">
                <span className="text-(--fr-text-muted)">
                  {fieldName(field)}
                </span>
                <span className="break-words text-muted-foreground line-through decoration-(--fr-text-muted)">
                  {fieldText(field, versionFieldValue(before, field))}
                </span>
                <span className="break-words text-foreground">
                  {fieldText(field, versionFieldValue(after, field))}
                </span>
              </li>
            ))}
          </ul>
        </PanelSection>
      )}
      {diff.blocks.length > 0 && (
        <PanelSection
          title={`Blocks (${diff.blocks.length})`}
          className={cn(diff.fields.length === 0 && "[&>div]:border-t-0")}
        >
          <ul className="m-0 grid list-none px-1.5">
            {diff.blocks.map(({ id, change }) => {
              const block = blockOf(
                change === "removed" ? before.content : after.content,
                id,
              );
              return (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => onFocus(id, change)}
                    className="flex h-8 w-full items-center gap-2 rounded-md px-1.5 text-left hover:bg-(--fr-button-hover) focus-visible:outline-2 focus-visible:outline-ring"
                    title="Show it in the previews"
                  >
                    <block.Icon className="size-3.5 shrink-0 text-(--fr-text-muted)" />
                    <span className="min-w-0 truncate text-foreground">
                      {block.name}
                      {block.hint && (
                        <span className="text-(--fr-text-muted)">
                          {" "}
                          {block.hint}
                        </span>
                      )}
                    </span>
                    <span className="ml-auto flex shrink-0 items-center gap-1.5 text-[11px] text-muted-foreground">
                      <span
                        aria-hidden
                        className={cn(
                          "size-1.5 rounded-full",
                          changeTone[change],
                        )}
                      />
                      {label[change]}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </PanelSection>
      )}
    </div>
  );
}

/**
 * Admin → Pages: the latest few publishes in the inspector, and the full
 * history over the list.
 */
export function PageHistorySection({ page }: { page: PageSummary }) {
  const navigate = useNavigate();
  const search = useSearch({ from: "/admin/pages" });
  const versions = useQuery(pageVersionsOptions(page.id));
  const latest = versions.data?.versions.slice(0, 3) ?? [];
  const go = (view: PagesSearch, replace = true) =>
    void navigate({
      to: "/admin/pages",
      search: (prev) => ({ ...prev, ...view }),
      replace,
      // The dialog animates itself; a page crossfade per pick lags the keys.
      viewTransition: false,
    });
  const open = (version?: string) =>
    go({ selected: page.id, history: true, version }, false);
  return (
    <PanelSection title="History">
      <div className="grid gap-1 pl-1">
        {versions.isPending ? (
          <Skeleton className="mx-1.5 h-10" />
        ) : versions.isError ? (
          <QueryError error={versions.error} retry={() => versions.refetch()} />
        ) : latest.length === 0 ? (
          <p className="px-1.5 text-(--fr-text-muted) leading-[1.6]">
            {page.status === "published"
              ? "Kept from the next publish on."
              : "Each publish is kept here, to compare and restore."}
          </p>
        ) : (
          <ul aria-label="Recent versions" className="m-0 grid list-none p-0">
            {latest.map((version) => (
              <li key={version.id}>
                <button
                  type="button"
                  onClick={() => open(version.id)}
                  className="grid w-full gap-0.5 rounded-md px-1.5 py-1.5 text-left hover:bg-(--fr-button-hover)"
                >
                  <span className="flex items-center gap-2">
                    <span className="font-[550] text-foreground">
                      Version {version.number}
                    </span>
                    {version.live && <Badge variant="success">Live</Badge>}
                    <span className="ml-auto text-(--fr-text-muted)">
                      {relativeTime(version.createdAt)}
                    </span>
                  </span>
                  <span className="truncate text-muted-foreground">
                    {version.summary}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {latest.length > 0 && (
          <div className="pt-1 pl-1.5">
            <Button variant="secondary" onClick={() => open()}>
              <History />
              Open history
            </Button>
          </div>
        )}
      </div>
      <PageHistoryDialog
        pageId={page.id}
        open={!!search.history && search.selected === page.id}
        view={search}
        onView={(view) => go(view)}
        onClose={() => go(closedHistory)}
      />
    </PanelSection>
  );
}
