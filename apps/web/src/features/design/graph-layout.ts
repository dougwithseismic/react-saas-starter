/*
 * The whole-product Map as plain data (PRD 107, part C): every site page,
 * site block, app route and component as a node, joined by "renders" and
 * "links to" edges, laid out in a column per kind. Tested on its own in
 * tests/design-graph.test.ts.
 *
 * - A site page renders the blocks its draft places, and links to the
 *   pages (or app screens) its blocks and menus link to.
 * - A layout route renders the routes inside it; a route renders the UI kit
 *   and feature components its page uses, and links to the routes it links
 *   to by a literal address.
 */
import {
  type DesignPage,
  type DesignRecord,
  designRecordMatches,
} from "@repo/contracts";
import type { CanvasSize, View } from "./canvas";
import { screenRoutes } from "./layout";
import type { Box, Point } from "./map-layout";
import type { MapEdgeKind, MapScope } from "./search";

export type GraphKind =
  | "page"
  | "block"
  | "layout"
  | "screen"
  | "feature"
  | "ui";

export type GraphNode = {
  /** A record's id, or `site:<slug>` for a site page (as Pages names it). */
  id: string;
  kind: GraphKind;
  name: string;
  /** Under the name: an address, or the group it's in. */
  detail: string;
  /** The design record, for everything but a site page. */
  record: DesignRecord | null;
  /** The site page, for a site page. */
  page: DesignPage | null;
  /** The address an app screen's live preview draws, when it has one. */
  screen: string | null;
};

export type EdgeKind = Exclude<MapEdgeKind, "none">;
export type GraphEdge = { from: string; to: string; kind: EdgeKind };

export type GraphColumn = { kind: GraphKind; title: string; ids: string[] };

export type Graph = {
  nodes: ReadonlyMap<string, GraphNode>;
  edges: GraphEdge[];
  columns: GraphColumn[];
};

const graphColumnTitles: Record<GraphKind, string> = {
  page: "Site pages",
  block: "Site blocks",
  layout: "Layouts",
  screen: "App screens",
  feature: "Feature components",
  ui: "UI kit",
};

/** The columns each scope draws, in order. */
const scopeKinds: Record<MapScope | "all", readonly GraphKind[]> = {
  site: ["page", "block"],
  app: ["layout", "screen", "feature", "ui"],
  all: ["page", "block", "layout", "screen", "feature", "ui"],
};

/** The node id of a site page, as Pages' `page` value names it. */
export const sitePageId = (page: DesignPage) => `site:${page.slug}`;

/**
 * The graph for `scope` (everything without one). An edge is drawn only
 * between nodes in it; a block or component the manifest doesn't know is
 * left out rather than drawn as a guess.
 */
export function buildGraph(
  records: readonly DesignRecord[],
  pages: readonly DesignPage[],
  scope?: MapScope,
): Graph {
  const kinds = scopeKinds[scope ?? "all"];
  const nodes = new Map<string, GraphNode>();
  const columns = new Map<GraphKind, string[]>(kinds.map((kind) => [kind, []]));
  const add = (node: GraphNode) => {
    const column = columns.get(node.kind);
    if (!column || nodes.has(node.id)) return;
    nodes.set(node.id, node);
    column.push(node.id);
  };

  // Site pages by address, parts (the header and footer) last.
  for (const page of [...pages].sort(
    (a, b) => Number(a.part) - Number(b.part) || a.path.localeCompare(b.path),
  ))
    add({
      id: sitePageId(page),
      kind: "page",
      name: page.title,
      detail: page.part ? "Every page" : page.path,
      record: null,
      page,
      screen: null,
    });
  const layouts = new Set<string>();
  for (const record of records)
    if (record.kind === "route" && record.parent) layouts.add(record.parent);
  // The screens a preview can draw come first, so the column opens live.
  const screens = new Map(
    screenRoutes(records).flatMap((group) =>
      group.routes.map((route) => [route.id, route.path] as const),
    ),
  );
  for (const record of [...records].sort(
    (a, b) => Number(!screens.has(a.id)) - Number(!screens.has(b.id)),
  ))
    add({
      id: record.id,
      kind:
        record.kind !== "route"
          ? record.kind
          : layouts.has(record.id)
            ? "layout"
            : "screen",
      name: record.name,
      detail:
        record.kind === "route" ||
        record.kind === "block" ||
        record.code === record.name
          ? record.group
          : record.code,
      record,
      page: null,
      screen: screens.get(record.id) ?? null,
    });

  const edges: GraphEdge[] = [];
  const seen = new Set<string>();
  const join = (from: string, to: string, kind: EdgeKind) => {
    const key = `${kind} ${from} ${to}`;
    if (from === to || seen.has(key) || !nodes.has(from) || !nodes.has(to))
      return;
    seen.add(key);
    edges.push({ from, to, kind });
  };
  // A link lands on the site page at that address, else the app screen
  // there: an index (`/admin/`) over its layout (`/admin`).
  const byPath = new Map<string, string>();
  for (const record of records) {
    if (record.kind !== "route" || !record.path) continue;
    if (record.id === "route:__root__") continue;
    const path = record.path.replace(/(.)\/$/, "$1").toLowerCase();
    if (!byPath.has(path) || record.path.endsWith("/"))
      byPath.set(path, record.id);
  }
  for (const page of pages)
    if (!page.part) byPath.set(page.path.toLowerCase(), sitePageId(page));
  for (const page of pages) {
    const from = sitePageId(page);
    for (const node of page.nodes)
      if (node.depth > 0) join(from, `block:${node.block}`, "renders");
    for (const path of page.links ?? []) {
      const to = byPath.get(path);
      if (to) join(from, to, "links");
    }
  }
  for (const record of records) {
    if (record.kind !== "route") continue;
    if (record.parent) join(record.parent, record.id, "renders");
    for (const id of record.renders) join(record.id, id, "renders");
    for (const id of record.links ?? []) join(record.id, id, "links");
  }

  return {
    nodes,
    edges,
    // A kind with nothing in it takes no room.
    columns: kinds
      .map((kind) => ({
        kind,
        title: graphColumnTitles[kind],
        ids: columns.get(kind) ?? [],
      }))
      .filter((column) => column.ids.length > 0),
  };
}

/** Which edges the Map draws for its `edges` setting. */
export function edgeShown(kinds: MapEdgeKind | undefined) {
  return (edge: GraphEdge) =>
    kinds === undefined ? true : kinds !== "none" && edge.kind === kinds;
}

/** The node and those joined to it by an edge `keep` lets through. */
export function joinedTo(
  edges: readonly GraphEdge[],
  id: string,
  keep: (edge: GraphEdge) => boolean,
): ReadonlySet<string> {
  const out = new Set([id]);
  for (const edge of edges) {
    if (!keep(edge)) continue;
    if (edge.from === id) out.add(edge.to);
    else if (edge.to === id) out.add(edge.from);
  }
  return out;
}

/** The ids a search finds, or null with nothing typed. */
export function matchGraph(
  graph: Graph,
  query: string | undefined,
): ReadonlySet<string> | null {
  const q = query?.trim().toLowerCase() ?? "";
  if (!q) return null;
  const found = new Set<string>();
  for (const node of graph.nodes.values()) {
    const hit = node.record
      ? designRecordMatches(node.record, q)
      : node.name.toLowerCase().includes(q) ||
        node.detail.toLowerCase().includes(q) ||
        node.id.toLowerCase().includes(q);
    if (hit) found.add(node.id);
  }
  return found;
}

export const graphSize = {
  /** A node: its title strip over a preview at a desktop's 16:10. */
  card: { w: 288, h: 40 + 180 },
  gapX: 24,
  gapY: 28,
  /** Between columns, where the edges run. */
  columnGap: 240,
  /** A column's title above its cards. */
  heading: 160,
} as const;

export type GraphColumnBox = GraphColumn & { x: number; width: number };
export type GraphLayout = {
  boxes: Map<string, Box>;
  columns: GraphColumnBox[];
  width: number;
  height: number;
};

/**
 * Where each node sits: a column per kind, each a grid of cards, as many
 * rows deep as makes the whole about as wide as a screen's 16:10.
 */
export function layoutGraph(graph: Graph): GraphLayout {
  const { card, gapX, gapY, columnGap, heading } = graphSize;
  const cellW = card.w + gapX;
  const cellH = card.h + gapY;
  const total = graph.columns.reduce(
    (sum, column) => sum + column.ids.length,
    0,
  );
  const gaps = Math.max(0, graph.columns.length - 1) * columnGap;
  // Rows r with cellW * total / r + gaps = 1.6 * cellH * r.
  const a = 1.6 * cellH;
  const rows = Math.max(
    4,
    Math.round(
      (gaps + Math.sqrt(gaps * gaps + 4 * a * cellW * total)) / (2 * a),
    ),
  );
  const boxes = new Map<string, Box>();
  const columns: GraphColumnBox[] = [];
  let x = 0;
  let width = 0;
  let height: number = heading;
  for (const column of graph.columns) {
    const across = Math.max(1, Math.ceil(column.ids.length / rows));
    column.ids.forEach((id, index) => {
      const box = {
        x: x + (index % across) * cellW,
        y: heading + Math.floor(index / across) * cellH,
        w: card.w,
        h: card.h,
      };
      boxes.set(id, box);
      height = Math.max(height, box.y + box.h);
    });
    const columnWidth = across * cellW - gapX;
    columns.push({ ...column, x, width: columnWidth });
    width = Math.max(width, x + columnWidth);
    x += columnWidth + columnGap;
  }
  return { boxes, columns, width, height };
}

/**
 * The layout with the nodes someone moved where they put them, the canvas
 * grown to hold them. Every other node keeps its box, so it isn't redrawn.
 */
export function movedLayout(
  layout: GraphLayout,
  moved: Readonly<Record<string, Point>>,
): GraphLayout {
  const entries = Object.entries(moved);
  if (entries.length === 0) return layout;
  const boxes = new Map(layout.boxes);
  let { width, height } = layout;
  for (const [id, at] of entries) {
    const box = boxes.get(id);
    if (!box) continue;
    const next = { ...box, x: at.x, y: at.y };
    boxes.set(id, next);
    width = Math.max(width, next.x + next.w);
    height = Math.max(height, next.y + next.h);
  }
  return { ...layout, boxes, width, height };
}

/**
 * An edge's line: from the right of what renders or links to the left of
 * what's rendered or linked, as a curve. To a node beside or behind it (a
 * page linking to a page) it leaves from the left and bows out further left.
 */
export function edgePath(from: Box, to: Box): string {
  const y1 = from.y + from.h / 2;
  const y2 = to.y + to.h / 2;
  if (to.x >= from.x + from.w + 24) {
    const x1 = from.x + from.w;
    const x2 = to.x;
    const reach = Math.max(40, (x2 - x1) / 2);
    return `M${x1} ${y1}C${x1 + reach} ${y1} ${x2 - reach} ${y2} ${x2} ${y2}`;
  }
  const x1 = from.x;
  const x2 = to.x;
  const bow = Math.min(400, 60 + Math.abs(y2 - y1) * 0.15);
  const left = Math.min(x1, x2) - bow;
  return `M${x1} ${y1}C${left} ${y1} ${left} ${y2} ${x2} ${y2}`;
}

/** Many edges as one path, so a thousand lines are one element. */
export function edgesPath(
  edges: readonly GraphEdge[],
  boxes: ReadonlyMap<string, Box>,
  keep: (edge: GraphEdge) => boolean = () => true,
) {
  let out = "";
  let count = 0;
  for (const edge of edges) {
    if (!keep(edge)) continue;
    const from = boxes.get(edge.from);
    const to = boxes.get(edge.to);
    if (!from || !to) continue;
    out += edgePath(from, to);
    count += 1;
  }
  return { d: out, count };
}

/** The canvas's visible part, in its own units. */
function viewRect(view: View, size: CanvasSize): Box {
  const scale = view.zoom / 100;
  return {
    x: -view.x / scale,
    y: -view.y / scale,
    w: size.width / scale,
    h: size.height / scale,
  };
}

const overlaps = (box: Box, rect: Box) =>
  box.x < rect.x + rect.w &&
  box.x + box.w > rect.x &&
  box.y < rect.y + rect.h &&
  box.y + box.h > rect.y;

/**
 * Nodes draw live once so few are in view that each is worth drawing: no
 * more than `graphLiveLimit`, at 35% or more. Each live node boots the app
 * in a frame, so the Map never asks for hundreds (frames.ts then draws
 * those on screen first, four loading at a time).
 */
export const graphLiveLimit = 30;
const liveFrom = 35;

/**
 * The nodes to draw live: those in view or within a quarter of a screen of
 * it, so a short pan finds them drawn. Null when there are too many in
 * view, or the canvas is too far out, for any to draw.
 */
export function liveNodes(
  boxes: ReadonlyMap<string, Box>,
  view: View,
  size: CanvasSize,
): ReadonlySet<string> | null {
  if (view.zoom < liveFrom || size.width === 0) return null;
  const rect = viewRect(view, size);
  const near = {
    x: rect.x - rect.w / 4,
    y: rect.y - rect.h / 4,
    w: rect.w * 1.5,
    h: rect.h * 1.5,
  };
  let inView = 0;
  const out = new Set<string>();
  for (const [id, box] of boxes) {
    if (!overlaps(box, near)) continue;
    out.add(id);
    if (overlaps(box, rect)) inView += 1;
    if (inView > graphLiveLimit) return null;
  }
  return out;
}

/**
 * Where the Map opens the first time: the top left, zoomed so about half
 * the live limit fills the screen, so it opens drawing live (past 100% on
 * a big screen, where more would fit).
 */
export function startView(size: CanvasSize): View {
  const { card, gapX, gapY } = graphSize;
  const cell = (card.w + gapX) * (card.h + gapY);
  const fits = Math.sqrt(
    (size.width * size.height) / (cell * graphLiveLimit * 0.5),
  );
  return {
    x: 24,
    y: 24,
    zoom: Math.round(Math.min(200, Math.max(liveFrom, fits * 100))),
  };
}
