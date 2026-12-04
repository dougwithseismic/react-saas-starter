/*
 * Admin → Design's Map (PRD 107, part C): the whole product on one canvas.
 * Every site page and site block, and every app layout, screen, feature
 * component and UI kit component, in a column per kind, joined by lines
 * for what renders what and what links to what (graph-layout.ts). Zoomed
 * in until no more than thirty are in view, the nodes draw live, through
 * the same previews, places and turns as Pages and the page maps
 * (preview.tsx, frames.ts); further out they rest, so the Map never boots
 * hundreds of frames.
 *
 * A click selects a node and lights what it's joined to, with its actions
 * beside it; a double-click opens it: a component's view, a site page in
 * the page editor, an app screen's map. A mouse drag moves a node; where
 * nodes were put and where the view was left are kept per admin for each
 * scope (map-store.ts). The scope, the lines, the search and the
 * selected node are in the URL. On a development server an admin also
 * sees which nodes' files changed since `main`, and can open them in the
 * editor (dev-extras.ts).
 */
import type { DesignManifest, DesignPage } from "@repo/contracts";
import {
  Badge,
  Button,
  cn,
  SearchField,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  AppWindow,
  Blocks,
  Component as ComponentIcon,
  Copy,
  ExternalLink,
  FileText,
  LayoutGrid,
  MapPin,
  Network,
  PanelsTopLeft,
  PenLine,
  Puzzle,
  RotateCcw,
  SquareCode,
  SquareDashedMousePointer,
} from "lucide-react";
import {
  memo,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useMediaQuery } from "../../lib/media-query";
import { sessionOptions } from "../auth/queries";
import { useMapNotes } from "./annotate/map-notes";
import {
  type CanvasApi,
  type CanvasSize,
  DesignCanvas,
  type View,
} from "./canvas";
import { kindBadge } from "./card";
import { type DevExtras, useDevExtras } from "./dev-extras";
import { entryFor } from "./entry";
import { isMoving, onStill } from "./frames";
import {
  buildGraph,
  edgeShown,
  edgesPath,
  type GraphKind,
  type GraphNode,
  graphSize,
  joinedTo,
  layoutGraph,
  liveNodes,
  matchGraph,
  movedLayout,
  sitePageId,
  startView,
} from "./graph-layout";
import { plural } from "./layout";
import { useAppTheme } from "./live-frame";
import type { Box, Point } from "./map-layout";
import { graphKey, useMapStore, useMoved } from "./map-store";
import {
  CardFrame,
  CardMenu,
  itemClass,
  useCardPointer,
  useZoomRef,
} from "./page-map";
import {
  PagePreview,
  previewViewport,
  ScreenPreview,
  WorkshopPreview,
} from "./preview";
import type { DesignSearch, MapEdgeKind, MapScope } from "./search";
import { Shell, useSearchBox } from "./shell";

const scopeLabels = {
  all: "Everything",
  site: "The site",
  app: "The app",
} as const satisfies Record<MapScope | "all", string>;

const edgeLabels = {
  all: "All lines",
  renders: "Renders",
  links: "Links to",
  none: "No lines",
} as const satisfies Record<MapEdgeKind | "all", string>;

const kindIcons = {
  page: FileText,
  block: Blocks,
  layout: PanelsTopLeft,
  screen: AppWindow,
  feature: Puzzle,
  ui: ComponentIcon,
} as const satisfies Record<GraphKind, unknown>;

const kindWords = {
  page: "Page",
  block: "Block",
  layout: "Layout",
  screen: "Screen",
  feature: "Feature",
  ui: "UI kit",
} as const satisfies Record<GraphKind, string>;

const sameIds = (
  a: ReadonlySet<string> | null,
  b: ReadonlySet<string> | null,
) => {
  if (a === b) return true;
  if (!a || !b || a.size !== b.size) return false;
  for (const id of a) if (!b.has(id)) return false;
  return true;
};

/** How each set of lines is drawn, and how faint while a selection is lit. */
const edgeLooks: Record<
  "renders" | "links" | "selected",
  {
    stroke: string;
    opacity: number;
    lit: number;
    dash?: string;
    width?: number;
  }
> = {
  renders: { stroke: "stroke-(--fr-text-muted)", opacity: 0.2, lit: 0.06 },
  links: { stroke: "stroke-tint", opacity: 0.4, lit: 0.12, dash: "6 5" },
  selected: { stroke: "stroke-tint", opacity: 1, lit: 1, width: 2 },
};

export function MapGraph({
  manifest,
  pages,
  search,
}: {
  manifest: DesignManifest;
  pages: DesignPage[];
  search: DesignSearch;
}): ReactNode {
  const navigate = useNavigate({ from: "/admin/design" });
  const session = useQuery(sessionOptions);
  const phone = useMediaQuery("(max-width: 639px)");
  const theme = useAppTheme();
  const extras = useDevExtras();
  const input = useRef<HTMLInputElement>(null);
  const canvas = useRef<CanvasApi>(null);
  const [query, setQuery] = useSearchBox(search.q);

  const graph = useMemo(
    () => buildGraph(manifest.records, pages, search.scope),
    [manifest, pages, search.scope],
  );

  const key = graphKey(session.data?.user.id, search.scope);
  const moved = useMoved(key);
  const move = useMapStore((state) => state.move);
  const look = useMapStore((state) => state.look);
  const reset = useMapStore((state) => state.reset);
  const moveNode = useCallback(
    (id: string, at: Point) => move(key, id, at),
    [move, key],
  );
  const [drag, setDrag] = useState<{ id: string; at: Point } | null>(null);
  const base = useMemo(() => layoutGraph(graph), [graph]);
  // Where nodes rest, with a dragged node laid over it, so a drag redraws
  // only that node's lines.
  const still = useMemo(() => movedLayout(base, moved), [base, moved]);
  const layout = useMemo(
    () => (drag ? movedLayout(still, { [drag.id]: drag.at }) : still),
    [still, drag],
  );

  const selected =
    search.node && graph.nodes.has(search.node) ? search.node : null;
  // In place: a view transition would hold the pointer while it runs, and
  // a drag that follows the click would be lost.
  const select = useCallback(
    (id: string | null) =>
      void navigate({
        search: (prev) => ({ ...prev, node: id ?? undefined }),
        replace: true,
        viewTransition: false,
      }),
    [navigate],
  );

  // Which nodes draw live, worked out as the view moves; the cards are
  // drawn again only when that changes.
  const [live, setLive] = useState<ReadonlySet<string> | null>(null);
  const seen = useRef<{ view: View; size: CanvasSize } | null>(null);
  const boxesNow = useRef(layout.boxes);
  boxesNow.current = layout.boxes;
  const relive = useCallback((boxes: ReadonlyMap<string, Box>) => {
    const now = seen.current;
    if (!now) return;
    const next = liveNodes(boxes, now.view, now.size);
    setLive((prev) => (sameIds(prev, next) ? prev : next));
  }, []);
  useEffect(() => relive(layout.boxes), [relive, layout.boxes]);
  // Where the view was left, kept a moment after it stops moving.
  const keep = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(keep.current), []);
  // The canvas reads both through refs, so neither needs to be stable.
  // While the canvas moves the live set holds; it's worked out again once
  // the canvas comes to rest (frames.ts).
  useEffect(() => onStill(() => relive(boxesNow.current)), [relive]);
  const onView = (view: View, size: CanvasSize) => {
    seen.current = { view, size };
    if (!isMoving()) relive(boxesNow.current);
    clearTimeout(keep.current);
    keep.current = setTimeout(() => look(key, view), 400);
  };
  const opening = (size: CanvasSize) =>
    useMapStore.getState().layouts[key]?.view ?? startView(size);

  // A node selected by its address, or found from the search, is brought
  // into view once the canvas has drawn its start.
  const [reveal, setReveal] = useState<string | null>(selected);
  useEffect(() => {
    if (!reveal) return;
    const box = layout.boxes.get(reveal);
    if (!box) return;
    const frame = requestAnimationFrame(() => {
      canvas.current?.reveal(box);
      setReveal(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [reveal, layout.boxes]);

  // Notes pinned on cards (PRD 111, part B). Its Escape, leaving annotate
  // mode, goes before the selection's.
  const notes = useMapNotes({
    nodes: graph.nodes,
    annotating: Boolean(search.annotate),
    noteId: search.note,
    theme,
    onAnnotating: (on) =>
      void navigate({
        search: (prev) => ({ ...prev, annotate: on || undefined }),
        replace: true,
        viewTransition: false,
      }),
    onSaved: (note) =>
      void navigate({
        search: (prev) => ({ ...prev, note: note.id }),
        replace: true,
        viewTransition: false,
      }),
  });

  // Escape lets the selection go.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !selected || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, [role=dialog], [role=menu]"))
        return;
      select(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, select]);

  const shown = useMemo(() => edgeShown(search.edges), [search.edges]);
  const lineCount = useMemo(
    () => graph.edges.filter(shown).length,
    [graph, shown],
  );
  // Every line of a kind is one path, drawn where nodes rest; the dragged
  // node's, else the selected node's, are drawn on top.
  const dragged = drag?.id;
  const lines = useMemo(() => {
    const ofKind = (kind: "renders" | "links") =>
      edgesPath(
        graph.edges,
        still.boxes,
        (edge) =>
          edge.kind === kind &&
          shown(edge) &&
          edge.from !== dragged &&
          edge.to !== dragged,
      );
    return { renders: ofKind("renders"), links: ofKind("links") };
  }, [graph, still.boxes, shown, dragged]);
  const focus = dragged ?? selected;
  const focusLines = useMemo(
    () =>
      focus
        ? edgesPath(
            graph.edges,
            layout.boxes,
            (edge) => shown(edge) && (edge.from === focus || edge.to === focus),
          )
        : null,
    [graph, layout.boxes, focus, shown],
  );
  const lit = useMemo(
    () =>
      selected && search.edges !== "none"
        ? joinedTo(graph.edges, selected, shown)
        : null,
    [graph, selected, search.edges, shown],
  );
  const matched = useMemo(() => matchGraph(graph, query), [graph, query]);
  const changes = useMemo(() => {
    const out = new Map<string, "changed" | "new">();
    if (!extras) return out;
    for (const node of graph.nodes.values()) {
      const change = node.record ? extras.change(node.record) : undefined;
      if (change) out.set(node.id, change);
    }
    return out;
  }, [graph, extras]);

  const findFirst = () => {
    if (!matched) return;
    for (const column of graph.columns)
      for (const id of column.ids)
        if (matched.has(id)) {
          select(id);
          setReveal(id);
          return;
        }
  };

  const hasMoved = Object.keys(moved).length > 0;
  const selectedNode = selected ? graph.nodes.get(selected) : undefined;
  const selectedBox = selected ? layout.boxes.get(selected) : undefined;
  // Made once per selection: the overlay is drawn on every pan frame.
  const actions = useMemo(
    () => (selectedNode ? actionsFor(selectedNode, extras) : []),
    [selectedNode, extras],
  );

  return (
    <Shell
      view="map"
      controls={
        <div className="flex min-w-0 flex-wrap items-center gap-2 max-sm:w-full">
          <MenuOf
            label="Show"
            value={search.scope ?? "all"}
            labels={scopeLabels}
            onChange={(value) =>
              void navigate({
                search: (prev) => ({
                  ...prev,
                  scope: value === "all" ? undefined : value,
                  node: undefined,
                }),
              })
            }
          />
          <MenuOf
            label="Lines"
            value={search.edges ?? "all"}
            labels={edgeLabels}
            onChange={(value) =>
              void navigate({
                search: (prev) => ({
                  ...prev,
                  edges: value === "all" ? undefined : value,
                }),
                replace: true,
              })
            }
          />
          <SearchField
            ref={input}
            aria-label="Search the map"
            placeholder="Search… ⌘K"
            maxLength={100}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") findFirst();
              if (event.key === "Escape") {
                setQuery("");
                event.currentTarget.blur();
              }
            }}
            className="w-48 min-w-0 max-sm:min-w-40 max-sm:flex-1"
          />
          <span
            role="status"
            className="whitespace-nowrap text-muted-foreground tabular-nums max-md:sr-only"
          >
            {matched
              ? `${matched.size} of ${graph.nodes.size}`
              : `${plural(graph.nodes.size, "node")} · ${plural(lineCount, "line")}`}
          </span>
          {extras && (
            <span
              data-dev-legend=""
              title="On this machine only: files that differ from main"
              className="flex shrink-0 items-center gap-1.5 text-[11px] text-muted-foreground"
            >
              <span className="size-2 rounded-full bg-(--fr-warning)" />
              Changed
              <span className="size-2 rounded-full bg-success" />
              New
              <span className="tabular-nums">· {changes.size}</span>
            </span>
          )}
          {notes.button}
          {hasMoved && (
            <Button
              variant="ghost"
              className="shrink-0"
              aria-label="Reset layout"
              title="Put every node back where the map lays it out"
              onClick={() => reset(key)}
            >
              <RotateCcw />
              <span className="max-md:sr-only">Reset layout</span>
            </Button>
          )}
        </div>
      }
    >
      <DesignCanvas
        label="Map of the product"
        resetKey="map"
        api={canvas}
        opening={opening}
        onView={onView}
        onFind={() => input.current?.focus()}
        onBackground={() => select(null)}
        overlay={(view) => (
          <>
            {notes.active ? (
              <p
                data-annotate-hint=""
                className="pointer-events-none absolute top-3 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-full bg-menu px-3 py-1 text-[12px] text-muted-foreground shadow-menu"
              >
                Click a component or a screen to pin a note
              </p>
            ) : (
              !live && (
                <p
                  data-live-hint=""
                  className="pointer-events-none absolute top-3 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-full bg-menu px-3 py-1 text-[12px] text-muted-foreground shadow-menu"
                >
                  Zoom in to draw them live
                </p>
              )
            )}
            {selectedNode && selectedBox && (
              <CardMenu
                view={view}
                box={selectedBox}
                phone={phone}
                name={selectedNode.name}
                items={actions}
              />
            )}
          </>
        )}
      >
        <div
          data-graph-map={search.scope ?? "all"}
          className="relative"
          style={{ width: layout.width, height: layout.height }}
        >
          {base.columns.map((column) => (
            <h2
              key={column.kind}
              className="absolute flex items-baseline gap-4 whitespace-nowrap font-[550] text-[56px] text-foreground leading-none"
              style={{ left: column.x, top: 40 }}
            >
              {column.title}
              <span className="text-(--fr-text-muted) tabular-nums">
                {column.ids.length}
              </span>
            </h2>
          ))}
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-0 overflow-visible"
            width={layout.width}
            height={layout.height}
          >
            {(
              [
                ["renders", lines.renders],
                ["links", lines.links],
                ["selected", focusLines],
              ] as const
            ).map(([kind, path]) => {
              if (!path?.count) return null;
              const look = edgeLooks[kind];
              return (
                <path
                  key={kind}
                  data-edges={kind}
                  data-count={path.count}
                  d={path.d}
                  fill="none"
                  className={look.stroke}
                  strokeOpacity={lit ? look.lit : look.opacity}
                  strokeWidth={look.width ?? 1}
                  strokeDasharray={look.dash}
                  vectorEffect="non-scaling-stroke"
                />
              );
            })}
          </svg>
          {base.columns.flatMap((column) =>
            column.ids.map((id) => {
              const node = graph.nodes.get(id);
              const box = layout.boxes.get(id);
              if (!node || !box) return null;
              return (
                <GraphCard
                  key={id}
                  node={node}
                  box={box}
                  live={live?.has(id) ?? false}
                  dim={
                    (lit !== null && !lit.has(id)) ||
                    (matched !== null && !matched.has(id))
                  }
                  selected={selected === id}
                  change={changes.get(id)}
                  theme={theme}
                  onSelect={select}
                  onMove={moveNode}
                  onDrag={setDrag}
                />
              );
            }),
          )}
          {notes.layer(layout.boxes)}
        </div>
      </DesignCanvas>
      {notes.box}
    </Shell>
  );
}

/* A node ------------------------------------------------------------------ */

const GraphCard = memo(function GraphCard({
  node,
  box,
  live,
  dim,
  selected,
  change,
  theme,
  onSelect,
  onMove,
  onDrag,
}: {
  node: GraphNode;
  box: Box;
  /** Near enough the screen, and few enough in view, to draw live. */
  live: boolean;
  /** Not joined to the selected node, or not found by the search. */
  dim: boolean;
  selected: boolean;
  change: "changed" | "new" | undefined;
  theme: "light" | "dark";
  onSelect: (id: string) => void;
  onMove: (id: string, at: Point) => void;
  onDrag: (drag: { id: string; at: Point } | null) => void;
}) {
  const navigate = useNavigate();
  const { record, page } = node;
  const entry = useMemo(() => (record ? entryFor(record.id) : null), [record]);
  const pointer = useCardPointer({
    id: node.id,
    box,
    onSelect,
    onMove,
    onDrag,
    onOpen: page
      ? () =>
          void navigate({
            to: "/admin/pages/$pageId/edit",
            params: { pageId: page.id },
          })
      : record?.kind === "route"
        ? () =>
            void navigate({
              to: "/admin/design",
              search: { view: "pages", page: record.id },
            })
        : record && entry
          ? () =>
              void navigate({
                to: "/admin/design/c/$id",
                params: { id: record.id },
              })
          : undefined,
  });
  useZoomRef(pointer);
  const Icon = kindIcons[node.kind];
  const thumb = { w: box.w, h: graphSize.card.h - 40 };
  // A page's state, or what kind of thing it is.
  const badge = page
    ? page.status === "published"
      ? ({ variant: "success", word: "Published" } as const)
      : ({ variant: "neutral", word: "Draft" } as const)
    : {
        variant: record ? kindBadge[record.kind] : ("neutral" as const),
        word: kindWords[node.kind],
      };

  let body: ReactNode;
  if (page)
    body = live ? (
      <PagePreview pageId={page.id} title={node.name} width={thumb.w} />
    ) : (
      <Resting
        what={plural(
          page.nodes.filter((each) => each.depth > 0).length,
          "block",
        )}
        note={page.part ? "On every page" : page.path}
      />
    );
  else if (record?.kind === "route")
    body =
      live && node.screen ? (
        <ScreenPreview path={node.screen} title={node.name} width={thumb.w} />
      ) : (
        <Resting
          what={
            node.kind === "layout"
              ? "Draws the screens inside it"
              : plural(record.renders.length, "component")
          }
          // One with a parameter, or that acts when it's opened, is drawn
          // live a component at a time on its map.
          note={node.screen ?? "Open its map to see it live"}
        />
      );
  else if (record && entry)
    body = live ? (
      <WorkshopPreview
        id={record.id}
        title={node.name}
        theme={record.kind === "block" ? "light" : theme}
        frameWidth={
          record.kind === "block"
            ? previewViewport.width
            : entry.minHeight
              ? 768
              : 390
        }
        width={thumb.w}
        height={thumb.h}
      />
    ) : (
      <Resting
        what={
          record.kind === "block"
            ? (record.about ?? record.group)
            : `Used in ${plural(record.uses, "file")}`
        }
        note={`${record.file}:${record.line}`}
      />
    );
  else
    body = (
      <Resting
        what="No workshop file yet"
        note={record ? `${record.file}:${record.line}` : undefined}
      />
    );

  return (
    <CardFrame
      id={node.id}
      box={box}
      selected={selected}
      label={`Select ${node.name}`}
      pointer={pointer}
      className={cn(
        "transition-opacity",
        dim && "opacity-35",
        change && "outline-3 outline-offset-2",
        change === "changed" && "outline-(--fr-warning)",
        change === "new" && "outline-success",
      )}
      strip={
        <div
          data-graph={node.kind}
          data-dim={dim || undefined}
          data-live={live || undefined}
          className="flex h-10 shrink-0 items-center gap-2 border-(--fr-card-border) border-b px-3"
        >
          <Icon className="size-3.5 shrink-0 text-(--fr-text-muted)" />
          <span className="grid min-w-0 flex-1">
            <span className="truncate font-[550] text-foreground leading-tight">
              {node.name}
            </span>
            <span className="truncate font-mono text-(--fr-text-muted) text-[10px] leading-tight">
              {node.detail}
            </span>
          </span>
          {change && (
            <Badge
              data-change={change}
              variant={change === "new" ? "success" : "warning"}
              className="shrink-0"
            >
              {change === "new" ? "New" : "Changed"}
            </Badge>
          )}
          <Badge variant={badge.variant} className="shrink-0">
            {badge.word}
          </Badge>
        </div>
      }
    >
      {body}
    </CardFrame>
  );
});

/** One of the toolbar's menus: a value from `labels`, by its label. */
function MenuOf<T extends string>({
  label,
  value,
  labels,
  onChange,
}: {
  label: string;
  value: T;
  labels: Record<T, string>;
  onChange: (value: T) => void;
}) {
  return (
    <Select value={value} onValueChange={(next) => onChange(next as T)}>
      <SelectTrigger aria-label={label} className="w-32 shrink-0">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {Object.entries<string>(labels).map(([key, text]) => (
          <SelectItem key={key} value={key}>
            {text}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** A node that isn't drawing live: what it holds, and where it lives. */
function Resting({ what, note }: { what: string; note?: string }) {
  return (
    <div
      data-resting=""
      className="grid h-full place-content-center gap-1 bg-canvas p-4 text-center"
    >
      <span className="line-clamp-2 font-[550] text-muted-foreground">
        {what}
      </span>
      {note && (
        <span className="truncate font-mono text-(--fr-text-muted) text-[11px]">
          {note}
        </span>
      )}
    </div>
  );
}

/* The selected node's actions ---------------------------------------------- */

function actionsFor(
  node: GraphNode,
  extras: DevExtras | null,
): { label: string; element: ReactNode }[] {
  const out: { label: string; element: ReactNode }[] = [];
  const { page, record } = node;
  if (page) {
    out.push(
      {
        label: "Open its map",
        element: (
          <Link
            to="/admin/design"
            search={{ view: "pages", page: sitePageId(page) }}
            className={itemClass}
          >
            <Network />
            Open its map
          </Link>
        ),
      },
      {
        label: "Edit in page editor",
        element: (
          <Link
            to="/admin/pages/$pageId/edit"
            params={{ pageId: page.id }}
            className={itemClass}
          >
            <PenLine />
            Edit in page editor
          </Link>
        ),
      },
    );
    if (page.status === "published" && !page.part)
      out.push({
        label: "Open the live page",
        element: (
          <a
            href={page.path}
            target="_blank"
            rel="noreferrer"
            className={itemClass}
          >
            <ExternalLink />
            Open the live page
          </a>
        ),
      });
    return out;
  }
  if (!record) return out;
  if (record.kind === "route") {
    out.push({
      label: "Open its map",
      element: (
        <Link
          to="/admin/design"
          search={{ view: "pages", page: record.id }}
          className={itemClass}
        >
          <Network />
          Open its map
        </Link>
      ),
    });
    if (node.screen)
      out.push({
        label: "Open the screen",
        element: (
          <a
            href={node.screen}
            target="_blank"
            rel="noreferrer"
            className={itemClass}
          >
            <ExternalLink />
            Open the screen
          </a>
        ),
      });
  } else {
    if (entryFor(record.id))
      out.push(
        {
          label: "Open in component view",
          element: (
            <Link
              to="/admin/design/c/$id"
              params={{ id: record.id }}
              search={{ state: "default" }}
              className={itemClass}
            >
              <SquareDashedMousePointer />
              Open in component view
            </Link>
          ),
        },
        {
          label: "Show all states",
          element: (
            <Link
              to="/admin/design/c/$id"
              params={{ id: record.id }}
              className={itemClass}
            >
              <LayoutGrid />
              Show all states
            </Link>
          ),
        },
      );
    out.push({
      label: "Show usage",
      element: (
        <Link
          to="/admin/design"
          search={{ view: "pages", uses: record.id }}
          className={itemClass}
        >
          <MapPin />
          Show usage
        </Link>
      ),
    });
  }
  if (extras) {
    const where = `${record.file}:${record.line}`;
    out.push(
      {
        label: "Open in editor",
        element: (
          <a
            href={extras.editorHref(record.file, record.line)}
            className={itemClass}
          >
            <SquareCode />
            Open in editor
          </a>
        ),
      },
      {
        label: "Copy path",
        element: (
          <button
            type="button"
            className={itemClass}
            onClick={() => void navigator.clipboard?.writeText(where)}
          >
            <Copy />
            Copy path
          </button>
        ),
      },
    );
  }
  return out;
}
