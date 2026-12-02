/*
 * The page map as plain data (PRD 107, part B): a page's tree, where each
 * card sits, and the lines that join them. The page's card is on the left;
 * its top-level components run down a column to its right, and what's
 * nested in each branches off to the right of it, as a tree laid out from
 * the top. A card someone moved stays where they put it. Tested on its own
 * in tests/design.test.ts.
 */
import {
  type ComponentList,
  componentInstanceBlock,
  type DesignPage,
  type DesignRecord,
} from "@repo/contracts";
import { type InstanceCard, instanceCard } from "./layout";

export type MapNode = {
  id: string;
  /** null for the page's own components. */
  parent: string | null;
  /** The block or component's name in the code: "PricingPlans", "Button". */
  code: string;
  /** The design record it draws, when the manifest lists it. */
  record: DesignRecord | null;
  /** The name the editor's layers give it, when it was renamed. */
  label: string | null;
  /**
   * A component instance (PRD 78), which the manifest leaves out: named for
   * its component and variant, never drawn as a missing block.
   */
  instance?: InstanceCard;
  depth: number;
  children: string[];
};

export type MapTree = {
  nodes: ReadonlyMap<string, MapNode>;
  /** The page's own components, in order. */
  roots: string[];
};

/**
 * A site page's blocks, from its draft, in the editor's Layers order. Its
 * component instances are named from `components`, the components list,
 * once it's loaded.
 */
export function siteTree(
  page: DesignPage,
  byId: ReadonlyMap<string, DesignRecord>,
  components?: ComponentList["components"],
): MapTree {
  const nodes = new Map<string, MapNode>();
  const roots: string[] = [];
  for (const node of page.nodes) {
    if (node.id === "ROOT" || node.depth === 0) continue;
    const parent = node.parent === "ROOT" ? null : node.parent;
    const instance = node.block === componentInstanceBlock;
    nodes.set(node.id, {
      id: node.id,
      parent,
      code: node.block,
      record: instance ? null : (byId.get(`block:${node.block}`) ?? null),
      label: node.label,
      ...(instance
        ? {
            instance: instanceCard(
              {
                component: node.component?.id ?? null,
                variant: node.component?.variant ?? null,
              },
              components,
            ),
          }
        : {}),
      depth: node.depth - 1,
      children: [],
    });
    if (parent === null) roots.push(node.id);
    else nodes.get(parent)?.children.push(node.id);
  }
  return { nodes, roots };
}

/** An app route's UI kit components, from the manifest. */
export function routeTree(
  route: DesignRecord,
  byId: ReadonlyMap<string, DesignRecord>,
): MapTree {
  const nodes = new Map<string, MapNode>();
  const roots: string[] = [];
  for (const id of route.renders) {
    if (nodes.has(id)) continue;
    const record = byId.get(id) ?? null;
    nodes.set(id, {
      id,
      parent: null,
      code: record?.code ?? id.replace(/^[a-z]+:/, ""),
      record,
      label: null,
      depth: 0,
      children: [],
    });
    roots.push(id);
  }
  return { nodes, roots };
}

/**
 * What a card is called: its layer's name, else its record's (or for an
 * instance, its component's and variant's), else its code.
 */
export function nodeName(node: MapNode) {
  if (node.label) return node.label;
  if (node.instance)
    return node.instance.variant
      ? `${node.instance.title} · ${node.instance.variant}`
      : node.instance.title;
  return node.record?.name || node.code;
}

/** Whether a page's map has a component instance to name. */
export const holdsInstance = (page: DesignPage) =>
  page.nodes.some((node) => node.block === componentInstanceBlock);

/** A node's ancestors, outermost first. */
export function ancestorsOf(tree: MapTree, id: string): string[] {
  const out: string[] = [];
  let parent = tree.nodes.get(id)?.parent ?? null;
  while (parent && out.length < 200) {
    out.unshift(parent);
    parent = tree.nodes.get(parent)?.parent ?? null;
  }
  return out;
}

/** How many nodes are inside one, all the way down. */
export function insideCount(tree: MapTree, id: string): number {
  let total = 0;
  const stack = [...(tree.nodes.get(id)?.children ?? [])];
  while (stack.length > 0 && total < 10_000) {
    const next = stack.pop() as string;
    total += 1;
    stack.push(...(tree.nodes.get(next)?.children ?? []));
  }
  return total;
}

/** The nodes open at first: the page's own and those inside them. */
export function openAtFirst(tree: MapTree, depth = 2): Set<string> {
  const open = new Set<string>();
  for (const node of tree.nodes.values())
    if (node.depth < depth && node.children.length) open.add(node.id);
  return open;
}

/** Every node in the Explorer's order: depth-first, as the Layers panel. */
export function treeOrder(tree: MapTree): MapNode[] {
  const out: MapNode[] = [];
  const walk = (ids: readonly string[]) => {
    for (const id of ids) {
      const node = tree.nodes.get(id);
      if (!node) continue;
      out.push(node);
      walk(node.children);
    }
  };
  walk(tree.roots);
  return out;
}

export type Box = { x: number; y: number; w: number; h: number };
export type Point = { x: number; y: number };

export const mapSize = {
  /** The page's card: its preview and its title strip. */
  page: { w: 560, h: 350 + 44 },
  card: { w: 320, h: 180 + 40 },
  /** Between columns, where the lines run. */
  gapX: 120,
  gapY: 28,
} as const;

export type MapLayout = {
  page: Box;
  /** Every card drawn, by node id, in the order they're drawn. */
  boxes: Map<string, Box>;
  width: number;
  height: number;
};

/**
 * Where each card sits. A node's children are drawn when it's open; a
 * parent sits level with its first child, and a leaf takes the next row.
 * A card that was moved keeps its place, and the canvas grows to hold it.
 */
export function layoutMap(
  tree: MapTree,
  open: ReadonlySet<string>,
  moved: Readonly<Record<string, Point>> = {},
): MapLayout {
  const { page: pageSize, card, gapX, gapY } = mapSize;
  const page: Box = { x: 0, y: 0, ...pageSize, ...moved.ROOT };
  const boxes = new Map<string, Box>();
  const column = (depth: number) => pageSize.w + gapX + depth * (card.w + gapX);
  let cursor = 0;
  const place = (id: string, depth: number) => {
    const node = tree.nodes.get(id);
    if (!node) return;
    const top = cursor;
    boxes.set(id, { x: column(depth), y: top, ...card, ...moved[id] });
    const children = open.has(id) ? node.children : [];
    if (children.length === 0) {
      cursor += card.h + gapY;
      return;
    }
    for (const child of children) place(child, depth + 1);
    cursor = Math.max(cursor, top + card.h + gapY);
  };
  for (const id of tree.roots) place(id, 0);
  let width = page.x + page.w;
  let height = page.y + page.h;
  for (const box of boxes.values()) {
    width = Math.max(width, box.x + box.w);
    height = Math.max(height, box.y + box.h);
  }
  return { page, boxes, width, height };
}

/**
 * The line from a parent's right edge to a child's left: across, down and
 * across again with rounded corners, or a curve when the child was moved
 * behind its parent.
 */
export function connector(from: Box, to: Box, fromY?: number): string {
  const x1 = from.x + from.w;
  const y1 = fromY ?? from.y + Math.min(from.h / 2, mapSize.card.h / 2);
  const x2 = to.x;
  const y2 = to.y + Math.min(to.h / 2, mapSize.card.h / 2);
  if (x2 - x1 < 24) {
    const reach = Math.max(60, Math.abs(x2 - x1) / 2);
    return `M ${x1} ${y1} C ${x1 + reach} ${y1}, ${x2 - reach} ${y2}, ${x2} ${y2}`;
  }
  if (Math.abs(y2 - y1) < 1) return `M ${x1} ${y1} H ${x2}`;
  const mid = Math.round((x1 + x2) / 2);
  const r = Math.min(10, Math.abs(y2 - y1) / 2, (x2 - x1) / 4);
  const down = y2 > y1 ? 1 : -1;
  return [
    `M ${x1} ${y1}`,
    `H ${mid - r}`,
    `Q ${mid} ${y1} ${mid} ${y1 + r * down}`,
    `V ${y2 - r * down}`,
    `Q ${mid} ${y2} ${mid + r} ${y2}`,
    `H ${x2}`,
  ].join(" ");
}
