/*
 * Admin → Overlays (PRD 79, part C; PRD 88): every modal, slide-in,
 * banner, corner card and full-screen takeover as a card: a live thumbnail,
 * whether it's Live, Scheduled, Paused or a Draft, how it shows, what opens
 * it and who sees it in plain words, and its last 7 days' shows and rate.
 * Filters for status, kind and goal, the search and the sort are in the URL.
 * In priority order (drag a card, or Alt+Arrow on its handle, to move it),
 * the higher one goes first when several would open at once; quiet time
 * above the list keeps them from piling up. Each card pauses or resumes it,
 * opens its results, and its menu does the rest (PRD 88, part C). Viewers
 * read everything and browse the starters.
 */
import {
  filterOverlays,
  isReadOnly,
  type OverlayGoal,
  type OverlayKind,
  type OverlayList,
  type OverlayQuietMode,
  type OverlayRules,
  type OverlaySiteRulesInput,
  type OverlaySort,
  type OverlayStatus,
  type OverlaySummary,
  overlayDesignSummary,
  overlayGoalLabels,
  overlayGoals,
  overlayHref,
  overlayKindLabels,
  overlayKinds,
  overlayOpensSummary,
  overlayRate,
  overlayRuleLimits,
  overlayRulesSchema,
  overlaySortLabels,
  overlaySorts,
  overlayStatuses,
  overlayStatusLabels,
  overlayStatusOf,
  overlayWhoSummary,
  paywallDisplayLabels,
} from "@repo/contracts";
import {
  Badge,
  Button,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import {
  BarChart3,
  GripVertical,
  LayoutGrid,
  PanelsTopLeft,
  Plus,
} from "lucide-react";
import {
  type KeyboardEvent,
  type SyntheticEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post } from "../../lib/api";
import { relativeTime } from "../account/shared";
import { sessionOptions } from "../auth/queries";
import { count, percent } from "../experiments/queries";
import { paywallsOptions } from "../paywalls/queries";
import { ListToolbar } from "./list";
import {
  DeleteOverlayDialog,
  OverlayActions,
  overlayStatusBadge,
  PauseButton,
} from "./overlay-actions";
import { OverlayPreview } from "./overlay-preview";
import { overlayRulesOptions, overlaysOptions, pageOptions } from "./queries";
import type { OverlayListSearch } from "./search";
import { ShowsWhy } from "./shows-label";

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

function StatusBadges({ overlay }: { overlay: OverlaySummary }) {
  const status = overlayStatusOf(overlay);
  return (
    <span className="flex shrink-0 items-center gap-1.5">
      <Badge variant={overlayStatusBadge[status]}>
        {overlayStatusLabels[status]}
      </Badge>
      {overlay.status === "published" && overlay.hasUnpublishedChanges && (
        <Badge variant="label">Edited</Badge>
      )}
    </span>
  );
}

/** Whether the element has come near the screen, once. */
function useNearScreen<T extends Element>() {
  const ref = useRef<T>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element || near) return;
    if (typeof IntersectionObserver === "undefined") return setNear(true);
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setNear(true);
      },
      { rootMargin: "200px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [near]);
  return { ref, near };
}

/** Its draft as visitors would meet it, loaded once the card is near. */
function Thumbnail({ overlay }: { overlay: OverlaySummary }) {
  const { ref, near } = useNearScreen<HTMLDivElement>();
  const page = useQuery({ ...pageOptions(overlay.id), enabled: near });
  return (
    <div
      ref={ref}
      aria-hidden="true"
      inert
      className="pointer-events-none relative aspect-[1080/675] overflow-hidden border-(--fr-card-border) border-b bg-white"
    >
      {page.data ? (
        <OverlayPreview content={page.data.content} />
      ) : page.isError ? (
        <div className="absolute inset-0 grid place-items-center bg-(--fr-input) text-[12px] text-muted-foreground">
          No preview
        </div>
      ) : (
        <Skeleton className="absolute inset-0 rounded-none" />
      )}
    </div>
  );
}

function WeekStats({ overlay }: { overlay: OverlaySummary }) {
  const { shows, conversions } = overlay.week;
  if (!shows)
    return (
      <span className="inline-flex items-center gap-1 text-(--fr-text-muted)">
        No shows in the last 7 days
        <ShowsWhy />
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1 text-muted-foreground tabular-nums">
      <span>
        <span className="font-[550] text-foreground">{count(shows)}</span>{" "}
        {shows === 1 ? "show" : "shows"} ·{" "}
        <span className="font-[550] text-foreground">
          {percent(overlayRate(shows, conversions))}
        </span>{" "}
        acted · last 7 days
        <span className="sr-only">, visitors who allowed analytics</span>
      </span>
      <ShowsWhy />
    </span>
  );
}

function OverlayCard({
  overlay,
  place,
  total,
  movable,
  dragging,
  readOnly,
  titles,
  onDragStart,
  onDragEnd,
  onDrop,
  onMove,
  onDelete,
}: {
  overlay: OverlaySummary;
  place: number;
  total: number;
  movable: boolean;
  dragging: boolean;
  readOnly: boolean;
  titles: Record<string, string>;
  onDragStart: () => void;
  onDragEnd: () => void;
  onDrop: () => void;
  onMove: (to: number) => void;
  onDelete: () => void;
}) {
  const settings = overlay.settings;
  const status = overlayStatusOf(overlay);
  // A paywall (PRD 94) shows where locks put it, not by rules: its card
  // says how, and whether it's the site's default.
  const paywall = settings?.kind === "paywall";
  const paywalls = useQuery({ ...paywallsOptions, enabled: paywall });
  const isDefault = !!paywalls.data?.paywalls.find(
    (item) => item.id === overlay.id,
  )?.isDefault;
  return (
    <li
      aria-label={overlay.title}
      data-overlay={overlay.id}
      data-dragging={dragging || undefined}
      draggable={movable}
      onDragStart={(event) => {
        onDragStart();
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", overlay.name);
      }}
      onDragEnd={onDragEnd}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        onDrop();
      }}
      className="group/card relative grid content-start overflow-hidden rounded-(--fr-radius-lg,12px) border border-(--fr-card-border) bg-panel shadow-card transition-[border-color,opacity] duration-200 hover:border-tint/60 has-focus-visible:border-tint data-dragging:opacity-50 motion-reduce:transition-none"
    >
      <Thumbnail overlay={overlay} />
      <div className="grid min-w-0 gap-2 px-3 pt-2.5 pb-3">
        <div className="flex min-w-0 items-start gap-2">
          <PriorityHandle
            overlay={overlay}
            place={place}
            total={total}
            movable={movable}
            onMove={onMove}
          />
          <div className="grid min-w-0 flex-1">
            <h2 className="min-w-0 truncate font-[550] text-foreground">
              <Link
                to="/admin/pages/$pageId/edit"
                params={{ pageId: overlay.id }}
                className="outline-none hover:underline focus-visible:underline"
              >
                {overlay.title}
              </Link>
            </h2>
            {paywall ? (
              <span className="truncate text-(--fr-text-muted) text-[11px]">
                Shown where a page is locked
              </span>
            ) : (
              <span className="truncate font-mono text-(--fr-text-muted) text-[11px]">
                {overlayHref(overlay.name)}
              </span>
            )}
          </div>
          <StatusBadges overlay={overlay} />
        </div>
        {settings ? (
          <ul className="grid gap-0.5 text-[12px] leading-[1.5]">
            <li className="truncate text-foreground">
              {overlayDesignSummary(settings)}
            </li>
            {settings.kind === "paywall" ? (
              <li className="truncate text-muted-foreground">
                {[
                  "Paywall",
                  paywallDisplayLabels[settings.paywall.display],
                  isDefault ? "default" : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </li>
            ) : (
              <>
                <li className="truncate text-muted-foreground">
                  {status === "paused"
                    ? settings.kind === "inline"
                      ? "Paused: off its pages"
                      : settings.pausedLinks === "open"
                        ? "Paused: opens only from its link"
                        : "Paused: nothing opens it"
                    : overlayOpensSummary(settings)}
                </li>
                <li className="truncate text-muted-foreground">
                  {overlayWhoSummary(settings, { overlays: titles })}
                </li>
              </>
            )}
          </ul>
        ) : (
          <p className="text-[12px] text-destructive">
            Its settings need fixing in the editor
          </p>
        )}
        <div className="text-[12px]">
          <WeekStats overlay={overlay} />
          {status === "scheduled" && overlay.scheduledAt && (
            <span className="block text-(--fr-text-muted)">
              Publishes{" "}
              {new Date(overlay.scheduledAt).toLocaleString("en-GB", {
                day: "numeric",
                month: "short",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <Button size="sm" variant="secondary" asChild>
            <Link
              to="/admin/overlays/$overlayId"
              params={{ overlayId: overlay.id }}
              aria-label={`Results for ${overlay.title}`}
            >
              <BarChart3 />
              Results
            </Link>
          </Button>
          {!readOnly && <PauseButton overlay={overlay} />}
          <span
            className="min-w-0 flex-1 truncate text-right text-(--fr-text-muted) text-[11px]"
            title={new Date(overlay.updatedAt).toLocaleString("en-GB")}
          >
            Edited {relativeTime(overlay.updatedAt)}
          </span>
          <OverlayActions
            overlay={overlay}
            readOnly={readOnly}
            onDelete={onDelete}
            onMove={
              movable
                ? {
                    up: place > 0 ? () => onMove(place - 1) : undefined,
                    down:
                      place < total - 1 ? () => onMove(place + 1) : undefined,
                  }
                : undefined
            }
          />
        </div>
      </div>
    </li>
  );
}

const chip =
  "inline-flex h-7.5 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-(--fr-card-border) px-3 text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:border-transparent aria-[current=page]:bg-foreground aria-[current=page]:text-background";

/** Kind, goal and sort: side by side, sharing a phone's width. */
const filterSelect = "w-36 max-sm:w-0 max-sm:min-w-0 max-sm:flex-1";

/** Status chips, kind and goal menus, and the sort, all in the URL. */
function Filters({
  all,
  search,
}: {
  all: OverlaySummary[];
  search: OverlayListSearch;
}) {
  const navigate = useNavigate({ from: "/admin/overlays" });
  const set = (change: Partial<OverlayListSearch>) =>
    void navigate({
      search: (prev) => ({ ...prev, ...change }),
      replace: true,
      viewTransition: false,
    });
  const statusCount = (status?: OverlayStatus) =>
    status
      ? all.filter((item) => overlayStatusOf(item) === status).length
      : all.length;
  const kinds = overlayKinds.filter((kind) =>
    all.some((item) => item.settings?.kind === kind),
  );
  const goals = overlayGoals.filter((goal) =>
    all.some((item) => item.goal === goal),
  );
  const filtered = !!(search.status || search.kind || search.goal || search.q);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-border border-b px-5 py-2.5 text-[13px]">
      <nav
        aria-label="Status"
        className="-mx-5 sm:mx-0 min-w-0 max-sm:basis-full"
      >
        <ul className="flex gap-1.5 overflow-x-auto px-5 sm:px-0">
          {[undefined, ...overlayStatuses].map((status) => (
            <li key={status ?? "all"}>
              <Link
                to="."
                search={(prev: OverlayListSearch) => ({ ...prev, status })}
                replace
                viewTransition={false}
                // Current only when the whole search matches: the router
                // marks it so (aria-current="page").
                activeOptions={{ exact: true, includeSearch: true }}
                className={chip}
              >
                {status ? overlayStatusLabels[status] : "All"}
                <span className="text-[11px] opacity-60">
                  {statusCount(status)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {/* One row that moves under the chips when they don't fit side by
          side; on a phone it takes the full width, a third each. */}
      <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2 max-sm:basis-full">
        <Select
          value={search.kind ?? "all"}
          onValueChange={(value) =>
            set({ kind: value === "all" ? undefined : (value as OverlayKind) })
          }
        >
          <SelectTrigger aria-label="Kind" className={filterSelect}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Every kind</SelectItem>
            {(search.kind && !kinds.includes(search.kind)
              ? [...kinds, search.kind]
              : kinds
            ).map((kind) => (
              <SelectItem key={kind} value={kind}>
                {overlayKindLabels[kind]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={search.goal ?? "all"}
          onValueChange={(value) =>
            set({ goal: value === "all" ? undefined : (value as OverlayGoal) })
          }
        >
          <SelectTrigger aria-label="Goal" className={filterSelect}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Every goal</SelectItem>
            {(search.goal && !goals.includes(search.goal)
              ? [...goals, search.goal]
              : goals
            ).map((goal) => (
              <SelectItem key={goal} value={goal}>
                {overlayGoalLabels[goal]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={search.sort ?? "priority"}
          onValueChange={(value) =>
            set({
              sort: value === "priority" ? undefined : (value as OverlaySort),
            })
          }
        >
          <SelectTrigger aria-label="Sort by" className={filterSelect}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {overlaySorts.map((sort) => (
              <SelectItem key={sort} value={sort}>
                {overlaySortLabels[sort]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {filtered && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              set({
                status: undefined,
                kind: undefined,
                goal: undefined,
                q: undefined,
              })
            }
          >
            Clear filters
          </Button>
        )}
      </div>
    </div>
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
  const overlays = filterOverlays(all, search);
  const filtered = !!(
    search.status ||
    search.kind ||
    search.goal ||
    search.q?.trim() ||
    (search.sort && search.sort !== "priority")
  );
  // The order changes on the whole list in priority order only, never a
  // filtered or re-sorted part of it.
  const movable = !readOnly && !filtered && all.length > 1;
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
        searchLabel="Search overlays"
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
      {all.length > 0 && <Filters all={all} search={search} />}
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
        ) : overlays.length === 0 ? (
          <div className="grid justify-items-center gap-3 px-5 py-16 text-center">
            <p className="text-muted-foreground">No overlays match.</p>
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                void navigate({
                  search: (prev) => ({
                    ...prev,
                    status: undefined,
                    kind: undefined,
                    goal: undefined,
                    q: undefined,
                  }),
                })
              }
            >
              Clear filters
            </Button>
          </div>
        ) : (
          <ul
            aria-label="Overlays"
            className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] gap-4 p-5"
          >
            {overlays.map((overlay) => {
              const place = all.indexOf(overlay);
              return (
                <OverlayCard
                  key={overlay.id}
                  overlay={overlay}
                  place={place}
                  total={all.length}
                  movable={movable}
                  dragging={dragging === overlay.id}
                  readOnly={readOnly}
                  titles={titles}
                  onDragStart={() => setDragging(overlay.id)}
                  onDragEnd={() => setDragging(null)}
                  onDrop={() => {
                    if (dragging && movable) move(dragging, place);
                    setDragging(null);
                  }}
                  onMove={(to) => move(overlay.id, to)}
                  onDelete={() => setDeleting(overlay)}
                />
              );
            })}
          </ul>
        )}
      </div>
      <DeleteOverlayDialog
        overlay={deleting}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}
