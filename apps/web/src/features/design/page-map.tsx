/*
 * A page's map (PRD 107, part B): the page drawn live on the left, and
 * every component it holds to its right as a live card, joined to what it
 * sits in by a line. A site page's cards are its blocks, each drawn with
 * the props the page gives it; an app screen's are the UI kit components
 * it uses, each in its workshop's default state.
 *
 * The Explorer on the left is the same tree (the editor's layers for a
 * site page), and follows the canvas: selecting on either selects on both.
 * A selected card opens its actions beside it: edit it in the page editor,
 * open its component view, show all its states, or show where else it's
 * used. Cards can be dragged; where they were put is kept per admin.
 */
import {
  appRoutePath,
  componentTarget,
  type DesignKind,
  type DesignPage,
  type DesignRecord,
  isAppRouteTarget,
  isDesignComponent,
} from "@repo/contracts";
import {
  Badge,
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  PanelRow,
  SearchField,
  SidePanel,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  AppWindow,
  ChevronRight,
  Component as ComponentIcon,
  ExternalLink,
  FileText,
  Layers,
  LayoutGrid,
  MapPin,
  MessageSquare,
  PenLine,
  RotateCcw,
  Sparkles,
  SquareDashedMousePointer,
} from "lucide-react";
import {
  memo,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { sessionOptions } from "../auth/queries";
import { componentsOptions } from "../editor/components/queries";
import { iconFor } from "../editor/icons";
import {
  type CanvasApi,
  CanvasContext,
  DesignCanvas,
  type View,
} from "./canvas";
import { kindBadge } from "./card";
import { entryFor } from "./entry";
import { type DrawnPage, previewable } from "./layout";
import { useAppTheme } from "./live-frame";
import {
  ancestorsOf,
  type Box,
  connector,
  holdsInstance,
  insideCount,
  layoutMap,
  type MapNode,
  type MapTree,
  mapSize,
  nodeName,
  openAtFirst,
  type Point,
  routeTree,
  siteTree,
  treeOrder,
} from "./map-layout";
import { mapKey, useMapStore, useMoved } from "./map-store";
import {
  InstancePreview,
  PagePreview,
  ScreenPreview,
  WorkshopPreview,
} from "./preview";
import type { DesignSearch } from "./search";
import { Shell } from "./shell";

const root = "ROOT";

export function useMediaQuery(query: string) {
  return useSyncExternalStore(
    (onChange) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", onChange);
      return () => media.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

const kindWord = {
  block: "Block",
  ui: "UI kit",
  route: "Route",
  feature: "Feature",
} as const satisfies Record<DesignKind, string>;

/** The page a map draws, what to call it and where its key lives. */
function pageKeyOf(drawn: DrawnPage) {
  return drawn.kind === "site" ? `site:${drawn.page.slug}` : drawn.route.id;
}

export function PageMap({
  drawn,
  byId,
  search,
}: {
  drawn: DrawnPage;
  byId: ReadonlyMap<string, DesignRecord>;
  search: DesignSearch;
}): ReactNode {
  const pageKey = pageKeyOf(drawn);
  // Names the page's component instances (PRD 78); fetched only for one.
  const components = useQuery({
    ...componentsOptions,
    enabled: drawn.kind === "site" && holdsInstance(drawn.page),
  }).data?.components;
  const tree = useMemo(
    () =>
      drawn.kind === "site"
        ? siteTree(drawn.page, byId, components)
        : routeTree(drawn.route, byId),
    [drawn, byId, components],
  );
  // A new page starts with its own open nodes.
  return (
    <MapView
      key={pageKey}
      drawn={drawn}
      pageKey={pageKey}
      tree={tree}
      search={search}
    />
  );
}

function MapView({
  drawn,
  pageKey,
  tree,
  search,
}: {
  drawn: DrawnPage;
  pageKey: string;
  tree: MapTree;
  search: DesignSearch;
}) {
  const navigate = useNavigate({ from: "/admin/design" });
  const session = useQuery(sessionOptions);
  const phone = useMediaQuery("(max-width: 639px)");
  const [open, setOpen] = useState<ReadonlySet<string>>(() =>
    openAtFirst(tree),
  );
  const [sheet, setSheet] = useState(false);
  const [query, setQuery] = useState("");
  const filter = useRef<HTMLInputElement>(null);
  const canvas = useRef<CanvasApi>(null);
  const key = mapKey(session.data?.user.id, pageKey);
  const moved = useMoved(key);
  const move = useMapStore((state) => state.move);
  const reset = useMapStore((state) => state.reset);
  // One function for every card, so a card that didn't change isn't drawn again.
  const moveCard = useCallback(
    (id: string, at: Point) => move(key, id, at),
    [move, key],
  );
  const [drag, setDrag] = useState<{ id: string; at: Point } | null>(null);

  const selected =
    search.node && (search.node === root || tree.nodes.has(search.node))
      ? search.node
      : null;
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

  // A node selected out of sight (from the Explorer, or by its address)
  // opens what it's inside, and the canvas pans to it.
  const [reveal, setReveal] = useState<string | null>(selected);
  const openTo = useCallback(
    (id: string) => {
      const above = ancestorsOf(tree, id);
      setOpen((now) =>
        above.every((each) => now.has(each))
          ? now
          : new Set([...now, ...above]),
      );
    },
    [tree],
  );
  // Once for each selection, so what it's inside can be closed again.
  const openedFor = useRef<string | null>(null);
  useEffect(() => {
    if (selected === openedFor.current) return;
    openedFor.current = selected;
    if (selected && selected !== root) openTo(selected);
  }, [selected, openTo]);

  const layout = useMemo(
    () =>
      layoutMap(tree, open, drag ? { ...moved, [drag.id]: drag.at } : moved),
    [tree, open, moved, drag],
  );
  const boxOf = useCallback(
    (id: string) => (id === root ? layout.page : layout.boxes.get(id)),
    [layout],
  );
  useEffect(() => {
    if (!reveal) return;
    const box = boxOf(reveal);
    if (!box) return;
    // After the canvas has drawn its start. Done only once it has panned:
    // clearing it sooner would run this again and cancel the pan.
    const frame = requestAnimationFrame(() => {
      canvas.current?.reveal(box);
      setReveal(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [reveal, boxOf]);

  const pick = useCallback(
    (id: string, from: "canvas" | "explorer") => {
      select(id);
      if (from === "explorer") {
        // Picked again after what it's inside was closed: open it again.
        if (id !== root) openTo(id);
        setReveal(id);
        setSheet(false);
      }
    },
    [select, openTo],
  );
  const toggle = useCallback(
    (id: string) =>
      setOpen((now) => {
        const next = new Set(now);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    [],
  );

  // Escape lets the selection go.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !selected) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, [role=dialog], [role=menu]"))
        return;
      select(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, select]);

  const title =
    drawn.kind === "site"
      ? drawn.page.title
      : (drawn.route.path ?? drawn.route.name);
  const path =
    drawn.kind === "site" ? drawn.page.path : (drawn.route.path ?? "");
  const hasMoved = Object.keys(moved).length > 0;
  const onSelected = selected
    ? new Set([selected, ...ancestorsOf(tree, selected)])
    : null;

  const explorer = (
    <Explorer
      tree={tree}
      title={title}
      kind={drawn.kind}
      open={open}
      onToggle={toggle}
      selected={selected}
      onSelect={(id) => pick(id, "explorer")}
      query={query}
      onQuery={setQuery}
      filter={filter}
    />
  );

  return (
    <Shell
      view="pages"
      controls={
        <div className="flex min-w-0 items-center gap-1.5 max-sm:w-full">
          <nav
            aria-label="Breadcrumb"
            className="flex min-w-0 flex-1 items-center gap-1"
          >
            <Button
              variant="ghost"
              className="h-7 shrink-0 px-2"
              onClick={() =>
                void navigate({
                  search: (prev) => ({
                    ...prev,
                    page: undefined,
                    node: undefined,
                  }),
                })
              }
            >
              <LayoutGrid />
              Pages
            </Button>
            <ChevronRight
              aria-hidden="true"
              className="size-3 shrink-0 text-(--fr-text-muted)"
            />
            <span
              aria-current="page"
              className="truncate font-[550] text-foreground"
            >
              {title}
            </span>
          </nav>
          {phone && (
            <Button
              variant="secondary"
              className="shrink-0"
              aria-label="Explorer"
              onClick={() => setSheet(true)}
            >
              <Layers />
            </Button>
          )}
          {hasMoved && (
            <Button
              variant="ghost"
              className="shrink-0"
              aria-label="Reset layout"
              title="Put every card back where the map lays it out"
              onClick={() => reset(key)}
            >
              <RotateCcw />
              <span className="max-md:sr-only">Reset layout</span>
            </Button>
          )}
          {drawn.kind === "route" &&
            isAppRouteTarget(drawn.route.id) &&
            previewable(appRoutePath(drawn.route.id)) && (
              // The screen drawn whole, with its notes (PRD 111, part B).
              <Button asChild variant="secondary" className="shrink-0">
                <Link
                  to="/admin/design/c/$id"
                  params={{ id: drawn.route.id }}
                  search={{ panel: "notes" }}
                >
                  <MessageSquare />
                  <span className="max-sm:sr-only">Screen and notes</span>
                </Link>
              </Button>
            )}
          {drawn.kind === "site" && (
            <Button asChild variant="secondary" className="shrink-0">
              <Link
                to="/admin/pages/$pageId/edit"
                params={{ pageId: drawn.page.id }}
              >
                <PenLine />
                <span className="max-sm:sr-only">Edit page</span>
              </Link>
            </Button>
          )}
        </div>
      }
    >
      <div className="flex min-h-0 min-w-0 flex-1">
        {!phone && explorer}
        <DesignCanvas
          label={`Map of ${title}`}
          resetKey={`map:${pageKey}`}
          start="width"
          api={canvas}
          onFind={() => {
            if (phone) setSheet(true);
            else filter.current?.focus();
          }}
          onBackground={() => select(null)}
          overlay={(view) =>
            selected ? (
              <Actions
                view={view}
                box={boxOf(selected)}
                phone={phone}
                drawn={drawn}
                node={selected === root ? null : tree.nodes.get(selected)}
              />
            ) : null
          }
        >
          <div
            data-map={pageKey}
            className="relative"
            style={{ width: layout.width, height: layout.height }}
          >
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute top-0 left-0 overflow-visible"
              width={layout.width}
              height={layout.height}
            >
              {[...layout.boxes].map(([id, box]) => {
                const node = tree.nodes.get(id);
                if (!node) return null;
                const from = node.parent
                  ? layout.boxes.get(node.parent)
                  : layout.page;
                if (!from) return null;
                const lit = onSelected?.has(id) ?? false;
                return (
                  <g key={id} data-connector={id}>
                    <path
                      d={connector(from, box)}
                      fill="none"
                      className={
                        lit
                          ? "stroke-tint"
                          : "stroke-(--fr-text-muted) opacity-45"
                      }
                      strokeWidth={lit ? 2 : 1.25}
                    />
                    <circle
                      cx={box.x}
                      cy={box.y + Math.min(box.h / 2, mapSize.card.h / 2)}
                      r={3}
                      className={lit ? "fill-tint" : "fill-(--fr-text-muted)"}
                    />
                  </g>
                );
              })}
            </svg>
            <PageCard
              drawn={drawn}
              title={title}
              path={path}
              box={layout.page}
              selected={selected === root}
              onSelect={pick}
              onMove={moveCard}
              onDrag={setDrag}
            />
            {[...layout.boxes].map(([id, box]) => {
              const node = tree.nodes.get(id);
              if (!node) return null;
              return (
                <NodeCard
                  key={id}
                  node={node}
                  pageId={drawn.kind === "site" ? drawn.page.id : null}
                  box={box}
                  selected={selected === id}
                  closed={node.children.length > 0 && !open.has(id)}
                  inside={
                    node.children.length > 0 && !open.has(id)
                      ? insideCount(tree, id)
                      : 0
                  }
                  onToggle={toggle}
                  onSelect={pick}
                  onMove={moveCard}
                  onDrag={setDrag}
                />
              );
            })}
          </div>
        </DesignCanvas>
      </div>
      {phone && (
        <Dialog open={sheet} onOpenChange={setSheet}>
          <DialogContent
            aria-describedby={undefined}
            className="top-auto bottom-0 left-0 max-h-[75dvh] w-full max-w-none translate-x-0 translate-y-0 gap-2 rounded-t-xl rounded-b-none p-0 pt-3"
          >
            <DialogTitle className="px-4">Explorer</DialogTitle>
            <DialogDescription className="sr-only">
              Everything on {title}. Pick one to select it on the map.
            </DialogDescription>
            {explorer}
          </DialogContent>
        </Dialog>
      )}
    </Shell>
  );
}

/* The Explorer ----------------------------------------------------------- */

function Explorer({
  tree,
  title,
  kind,
  open,
  onToggle,
  selected,
  onSelect,
  query,
  onQuery,
  filter,
}: {
  tree: MapTree;
  title: string;
  kind: DrawnPage["kind"];
  open: ReadonlySet<string>;
  onToggle: (id: string) => void;
  selected: string | null;
  onSelect: (id: string) => void;
  query: string;
  onQuery: (value: string) => void;
  filter: RefObject<HTMLInputElement | null>;
}) {
  const list = useRef<HTMLElement>(null);
  const q = query.trim().toLowerCase();
  const rows = useMemo(() => {
    const all = treeOrder(tree);
    if (q)
      return all.filter(
        (node) =>
          nodeName(node).toLowerCase().includes(q) ||
          node.code.toLowerCase().includes(q),
      );
    // Closed nodes hide what's inside, as on the canvas.
    const shown: MapNode[] = [];
    const hidden = new Set<string>();
    for (const node of all) {
      if (node.parent && (hidden.has(node.parent) || !open.has(node.parent))) {
        hidden.add(node.id);
        continue;
      }
      shown.push(node);
    }
    return shown;
  }, [tree, q, open]);

  // The selected row stays in view.
  useEffect(() => {
    if (!selected) return;
    list.current
      ?.querySelector(`[data-explorer-row="${CSS.escape(selected)}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  return (
    <SidePanel
      aria-label="Explorer"
      className="gap-2 py-2.5 max-sm:w-full max-sm:border-r-0 max-sm:pb-5"
    >
      <SearchField
        ref={filter}
        aria-label="Find on this page"
        placeholder="Find… ⌘K"
        maxLength={100}
        value={query}
        onChange={(event) => onQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            onQuery("");
            event.currentTarget.blur();
          }
        }}
        className="shrink-0"
      />
      <nav ref={list} aria-label="Layers" className="grid shrink-0">
        <PanelRow
          data-explorer-row={root}
          icon={kind === "site" ? <FileText /> : <AppWindow />}
          label={<span className="truncate font-[550]">{title}</span>}
          selected={selected === root}
          aria-current={selected === root ? "true" : undefined}
          onClick={() => onSelect(root)}
        />
        {rows.map((node) => {
          const Icon =
            node.instance ||
            (node.record && isDesignComponent(node.record.kind))
              ? ComponentIcon
              : iconFor(node.code);
          const name = nodeName(node);
          return (
            <PanelRow
              key={node.id}
              data-explorer-row={node.id}
              depth={q ? 1 : node.depth + 1}
              icon={<Icon />}
              iconClassName={selected === node.id ? undefined : "text-tint"}
              label={
                <span className="flex min-w-0">
                  <span className="truncate">{name}</span>
                  {name !== node.code && (
                    <span className="ml-1.5 truncate opacity-60">
                      {node.code}
                    </span>
                  )}
                </span>
              }
              selected={selected === node.id}
              aria-current={selected === node.id ? "true" : undefined}
              expandable={!q && node.children.length > 0}
              expanded={open.has(node.id)}
              onToggle={() => onToggle(node.id)}
              onClick={() => onSelect(node.id)}
            />
          );
        })}
        {q && rows.length === 0 && (
          <p className="px-2 py-3 text-muted-foreground">
            Nothing here matches “{query.trim()}”.
          </p>
        )}
        {!q && tree.roots.length === 0 && (
          <p className="px-2 py-3 text-muted-foreground">
            {kind === "site"
              ? "This page has no blocks yet."
              : "This screen uses no UI kit or feature components itself."}
          </p>
        )}
      </nav>
    </SidePanel>
  );
}

/* Cards ------------------------------------------------------------------ */

/**
 * A card's pointer: a click selects it, a double-click opens it, and a
 * mouse drag moves it (a finger pans the canvas instead).
 */
export function useCardPointer({
  id,
  box,
  onSelect,
  onOpen,
  onMove,
  onDrag,
}: {
  id: string;
  box: Box;
  onSelect: (id: string, from: "canvas") => void;
  onOpen?: () => void;
  onMove: (id: string, at: Point) => void;
  onDrag: (drag: { id: string; at: Point } | null) => void;
}) {
  const press = useRef<{
    pointer: number;
    start: Point;
    origin: Point;
    zoom: number;
    moved: boolean;
  } | null>(null);
  const dragged = useRef(false);
  const zoomOf = useRef<() => number>(() => 100);
  return {
    zoomOf,
    props: {
      onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
        if (event.pointerType === "touch" || event.button !== 0) return;
        press.current = {
          pointer: event.pointerId,
          start: { x: event.clientX, y: event.clientY },
          origin: { x: box.x, y: box.y },
          zoom: zoomOf.current() / 100,
          moved: false,
        };
        dragged.current = false;
        // Held from the start: a quick drag leaves the card before its
        // first move is seen.
        event.currentTarget.setPointerCapture(event.pointerId);
      },
      onPointerMove: (event: ReactPointerEvent<HTMLElement>) => {
        const now = press.current;
        if (!now || now.pointer !== event.pointerId) return;
        const dx = (event.clientX - now.start.x) / now.zoom;
        const dy = (event.clientY - now.start.y) / now.zoom;
        if (!now.moved && Math.hypot(dx * now.zoom, dy * now.zoom) < 4) return;
        now.moved = true;
        onDrag({ id, at: { x: now.origin.x + dx, y: now.origin.y + dy } });
      },
      onPointerUp: (event: ReactPointerEvent<HTMLElement>) => {
        const now = press.current;
        press.current = null;
        if (!now?.moved) return;
        dragged.current = true;
        const dx = (event.clientX - now.start.x) / now.zoom;
        const dy = (event.clientY - now.start.y) / now.zoom;
        onMove(id, {
          x: Math.max(-4000, now.origin.x + dx),
          y: Math.max(-4000, now.origin.y + dy),
        });
        onDrag(null);
      },
      onPointerCancel: () => {
        if (press.current?.moved) onDrag(null);
        press.current = null;
      },
      onClick: () => {
        // The click that ends a drag doesn't select.
        if (dragged.current) {
          dragged.current = false;
          return;
        }
        onSelect(id, "canvas");
      },
      onDoubleClick: () => onOpen?.(),
    },
  };
}

export function CardFrame({
  id,
  box,
  selected,
  label,
  strip,
  children,
  pointer,
  className,
}: {
  id: string;
  box: Box;
  selected: boolean;
  label: string;
  strip: ReactNode;
  children: ReactNode;
  pointer: ReturnType<typeof useCardPointer>;
  className?: string;
}) {
  return (
    <div
      data-card=""
      data-map-card={id}
      data-selected={selected || undefined}
      className={cn(
        "absolute flex flex-col overflow-hidden rounded-(--fr-radius-card) border border-(--fr-card-border) bg-card shadow-card",
        selected && "ring-2 ring-tint",
        className,
      )}
      style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
    >
      {strip}
      <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
      {/* The whole card is one control: select, open, drag. */}
      <button
        type="button"
        aria-label={label}
        aria-pressed={selected}
        className="absolute inset-0 cursor-default rounded-(--fr-radius-card) outline-none focus-visible:ring-2 focus-visible:ring-tint focus-visible:ring-inset"
        {...pointer.props}
      />
    </div>
  );
}

/** Reads the canvas's zoom for a card's drag. */
export function useZoomRef(pointer: ReturnType<typeof useCardPointer>) {
  const api = useContext(CanvasContext);
  pointer.zoomOf.current = api.zoom;
}

const PageCard = memo(function PageCard({
  drawn,
  title,
  path,
  box,
  selected,
  onSelect,
  onMove,
  onDrag,
}: {
  drawn: DrawnPage;
  title: string;
  path: string;
  box: Box;
  selected: boolean;
  onSelect: (id: string, from: "canvas") => void;
  onMove: (id: string, at: Point) => void;
  onDrag: (drag: { id: string; at: Point } | null) => void;
}) {
  const navigate = useNavigate();
  const pointer = useCardPointer({
    id: root,
    box,
    onSelect,
    onMove,
    onDrag,
    onOpen:
      drawn.kind === "site"
        ? () =>
            void navigate({
              to: "/admin/pages/$pageId/edit",
              params: { pageId: drawn.page.id },
            })
        : undefined,
  });
  useZoomRef(pointer);
  return (
    <CardFrame
      id={root}
      box={box}
      selected={selected}
      label={`Select ${title}`}
      pointer={pointer}
      strip={
        <div className="flex h-11 shrink-0 items-center gap-2 border-(--fr-card-border) border-b px-3.5">
          {drawn.kind === "site" ? (
            <FileText className="size-3.5 shrink-0 text-(--fr-text-muted)" />
          ) : (
            <AppWindow className="size-3.5 shrink-0 text-(--fr-text-muted)" />
          )}
          <span className="truncate font-[550] text-[13px] text-foreground">
            {title}
          </span>
          <span className="truncate font-mono text-(--fr-text-muted) text-[11px]">
            {path}
          </span>
          <span className="ml-auto flex shrink-0 gap-1">
            {drawn.kind === "site" ? (
              drawn.page.status === "published" ? (
                <Badge variant="success">Published</Badge>
              ) : (
                <Badge variant="neutral">Draft</Badge>
              )
            ) : (
              <Badge variant="outline">{drawn.route.group}</Badge>
            )}
          </span>
        </div>
      }
    >
      {drawn.kind === "site" ? (
        <PagePreview pageId={drawn.page.id} title={title} width={box.w} />
      ) : drawn.route.path ? (
        <ScreenPreview path={drawn.route.path} title={title} width={box.w} />
      ) : (
        // A layout with no address of its own: nothing to draw alone.
        <div className="grid h-full place-content-center bg-canvas p-4 text-center text-muted-foreground">
          It has no address of its own to draw.
        </div>
      )}
    </CardFrame>
  );
});

const NodeCard = memo(function NodeCard({
  node,
  pageId,
  box,
  selected,
  closed,
  inside,
  onToggle,
  onSelect,
  onMove,
  onDrag,
}: {
  node: MapNode;
  /** The site page it's on; null on an app screen. */
  pageId: string | null;
  box: Box;
  selected: boolean;
  closed: boolean;
  inside: number;
  onToggle: (id: string) => void;
  onSelect: (id: string, from: "canvas") => void;
  onMove: (id: string, at: Point) => void;
  onDrag: (drag: { id: string; at: Point } | null) => void;
}) {
  const navigate = useNavigate();
  const theme = useAppTheme();
  const name = nodeName(node);
  const record = node.record;
  const entry = useMemo(() => (record ? entryFor(record.id) : null), [record]);
  // An instance's double-click opens its component's editor over the page.
  const edit = pageId ? node.instance?.edit : null;
  const pointer = useCardPointer({
    id: node.id,
    box,
    onSelect,
    onMove,
    onDrag,
    onOpen:
      record && entry
        ? () =>
            void navigate({
              to: "/admin/design/c/$id",
              params: { id: record.id },
            })
        : pageId && edit
          ? () =>
              void navigate({
                to: "/admin/pages/$pageId/edit",
                params: { pageId },
                search: { ...edit, node: node.id },
              })
          : undefined,
  });
  useZoomRef(pointer);
  const kind = record?.kind ?? (pageId ? "block" : "ui");
  const thumb = { w: box.w, h: mapSize.card.h - 40 };
  return (
    <CardFrame
      id={node.id}
      box={box}
      selected={selected}
      label={`Select ${name}`}
      pointer={pointer}
      strip={
        <div className="flex h-10 shrink-0 items-center gap-2 border-(--fr-card-border) border-b px-3">
          <span className="grid min-w-0 flex-1">
            <span className="truncate font-[550] text-foreground">{name}</span>
          </span>
          {closed && (
            <button
              type="button"
              // Over the card's own control.
              className="relative z-10 shrink-0 rounded-full bg-muted px-1.75 py-0.5 text-[11px] text-muted-foreground tabular-nums hover:bg-tint hover:text-white focus-visible:outline-2 focus-visible:outline-tint"
              aria-label={`Show the ${inside} inside ${name}`}
              onClick={() => onToggle(node.id)}
            >
              +{inside} inside
            </button>
          )}
          {node.instance ? (
            <Badge variant="component" className="shrink-0">
              Component
            </Badge>
          ) : (
            <Badge variant={kindBadge[kind]} className="shrink-0">
              {kindWord[kind]}
            </Badge>
          )}
        </div>
      }
    >
      {pageId ? (
        <InstancePreview
          pageId={pageId}
          node={node.id}
          title={name}
          width={thumb.w}
          height={thumb.h}
        />
      ) : entry && record ? (
        <WorkshopPreview
          id={record.id}
          title={name}
          theme={theme}
          frameWidth={entry.minHeight ? 768 : 390}
          width={thumb.w}
          height={thumb.h}
        />
      ) : (
        <div className="grid h-full place-content-center gap-1 bg-canvas p-4 text-center">
          <span className="font-[550] text-muted-foreground">
            No workshop file yet
          </span>
          {record && (
            <span className="truncate font-mono text-(--fr-text-muted) text-[11px]">
              {record.file}:{record.line}
            </span>
          )}
        </div>
      )}
    </CardFrame>
  );
});

/* The selected card's actions ---------------------------------------------- */

const menuWidth = 232;

function Actions({
  view,
  box,
  phone,
  drawn,
  node,
}: {
  view: View;
  box: Box | undefined;
  phone: boolean;
  drawn: DrawnPage;
  /** null for the page's own card. */
  node: MapNode | null | undefined;
}) {
  if (!box || node === undefined) return null;
  return (
    <CardMenu
      view={view}
      box={box}
      phone={phone}
      name={node ? nodeName(node) : pageTitle(drawn)}
      items={actionsFor(drawn, node)}
    />
  );
}

/** A selected card's menu, beside it on the canvas or along a phone's bottom. */
export function CardMenu({
  view,
  box,
  phone,
  name,
  items,
}: {
  view: View;
  box: Box;
  phone: boolean;
  name: string;
  items: { label: string; element: ReactNode }[];
}) {
  // The canvas's width: the menu goes right of the card when it fits there.
  const menu = useRef<HTMLElement>(null);
  const [room, setRoom] = useState(Number.POSITIVE_INFINITY);
  useLayoutEffect(() => {
    const canvas = menu.current?.parentElement;
    if (!canvas) return;
    const observer = new ResizeObserver(() => setRoom(canvas.clientWidth));
    observer.observe(canvas);
    setRoom(canvas.clientWidth);
    return () => observer.disconnect();
  }, []);
  const scale = view.zoom / 100;
  const list = (
    <ul className={cn("grid gap-0.5", phone && "flex overflow-x-auto")}>
      {items.map((item) => (
        <li key={item.label} className="shrink-0">
          {item.element}
        </li>
      ))}
      {items.length === 0 && (
        <li className="px-2 py-1.5 text-muted-foreground">
          No workshop file yet
        </li>
      )}
    </ul>
  );
  if (phone)
    return (
      <section
        ref={menu}
        aria-label={`${name}: actions`}
        data-card-actions=""
        className="absolute inset-x-2 bottom-16 z-10 grid gap-1 rounded-lg bg-menu p-1.5 shadow-menu"
      >
        <p className="truncate px-2 pt-0.5 font-[550] text-foreground">
          {name}
        </p>
        {list}
      </section>
    );
  // Beside the card on its right; under it when the right has no room, so
  // it never covers the card's parent on the left.
  const right = view.x + (box.x + box.w) * scale + 10;
  const beside = right + menuWidth + 8 <= room;
  const left = beside
    ? right
    : Math.max(8, Math.min(view.x + box.x * scale, room - menuWidth - 8));
  const top = beside
    ? Math.max(8, view.y + box.y * scale)
    : Math.max(8, view.y + (box.y + box.h) * scale + 8);
  return (
    <section
      ref={menu}
      aria-label={`${name}: actions`}
      data-card-actions=""
      className="absolute z-10 grid gap-1 rounded-lg bg-menu p-1.5 shadow-menu"
      style={{ width: menuWidth, top, left }}
    >
      <p className="truncate px-2 pt-0.5 font-[550] text-foreground">{name}</p>
      {list}
    </section>
  );
}

const pageTitle = (drawn: DrawnPage) =>
  drawn.kind === "site"
    ? drawn.page.title
    : (drawn.route.path ?? drawn.route.name);

export const itemClass =
  "flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-foreground outline-none hover:bg-tint hover:text-white focus-visible:bg-tint focus-visible:text-white [&_svg]:size-3.5 [&_svg]:shrink-0";

function actionsFor(
  drawn: DrawnPage,
  node: MapNode | null,
): { label: string; element: ReactNode }[] {
  const out: { label: string; element: ReactNode }[] = [];
  const page: DesignPage | null = drawn.kind === "site" ? drawn.page : null;
  if (!node) {
    if (page) {
      out.push({
        label: "Edit page",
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
      });
      if (page.status === "published" && !page.part)
        out.push({
          label: "Open page",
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
    } else if (drawn.kind === "route" && drawn.route.path) {
      out.push({
        label: "Open screen",
        element: (
          <a
            href={drawn.route.path}
            target="_blank"
            rel="noreferrer"
            className={itemClass}
          >
            <ExternalLink />
            Open the screen
          </a>
        ),
      });
    }
    return out;
  }
  if (page)
    out.push({
      label: "Edit in page editor",
      element: (
        <Link
          to="/admin/pages/$pageId/edit"
          params={{ pageId: page.id }}
          search={{ node: node.id }}
          className={itemClass}
        >
          <PenLine />
          Edit in page editor
        </Link>
      ),
    });
  const edit = node.instance?.edit;
  if (page && edit)
    out.push({
      label: "Edit component",
      element: (
        <Link
          to="/admin/pages/$pageId/edit"
          params={{ pageId: page.id }}
          search={{ ...edit, node: node.id }}
          className={itemClass}
        >
          <ComponentIcon />
          Edit component
        </Link>
      ),
    });
  // Its variants beside Current, and asking an agent for more (PRD 109).
  if (edit)
    out.push({
      label: "Open in Explore",
      element: (
        <Link
          to="/admin/design/c/$id"
          params={{ id: componentTarget(edit.component) }}
          search={{ panel: "explore" }}
          className={itemClass}
        >
          <Sparkles />
          Open in Explore
        </Link>
      ),
    });
  const record = node.record;
  if (record && entryFor(record.id)) {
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
  }
  if (record)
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
  return out;
}
