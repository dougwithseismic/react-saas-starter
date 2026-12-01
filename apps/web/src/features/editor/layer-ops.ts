/*
 * The editor's layer moves as plain tree work (PRD 77, part A): the order
 * layers come in, a selection tidied to its outermost layers, where a paste
 * may land, grouping into a Stack and back out, moving among siblings, which
 * rows a drag in Layers carries and where they may drop, which lock holds a
 * layer, a layer's given name, the marquee's pick and the zoom steps.
 * Nothing here knows Craft.js beyond reading its nodes' data, so each piece
 * is tested on its own.
 */

/** One layer's place in the tree: Craft's node data has these fields. */
export type TreeNode = {
  parent?: string | null;
  nodes: string[];
  linkedNodes?: Record<string, string>;
  /** The editor's own marks: `locked`, and `displayName` (its Layers name). */
  custom?: Record<string, unknown>;
};
export type Tree = Readonly<Record<string, TreeNode | undefined>>;

export const ROOT = "ROOT";

/** The editor's layers as a plain tree, from Craft's query. */
export function treeOf(query: {
  getNodes: () => Record<string, { data: TreeNode }>;
}): Tree {
  return Object.fromEntries(
    Object.entries(query.getNodes()).map(([id, node]) => [id, node.data]),
  );
}

/**
 * The outermost locked layer holding `id` (itself included), or null: a
 * lock covers the layer and everything inside it.
 */
export function lockedAt(
  get: (id: string) => TreeNode | undefined,
  id: string,
): string | null {
  let found: string | null = null;
  const seen = new Set<string>();
  for (let at: string | null | undefined = id; at && !seen.has(at); ) {
    seen.add(at);
    const node = get(at);
    if (node?.custom?.locked === true) found = at;
    at = node?.parent;
  }
  return found;
}

/** The longest name a layer takes in Layers. */
export const layerNameLimit = 100;

/**
 * What a rename keeps: the name without stray spaces, or null when it's
 * empty, which gives the layer its block's own name back.
 */
export function layerName(value: string): string | null {
  const name = value.trim().slice(0, layerNameLimit).trim();
  return name || null;
}

/** A layer's children as Layers lists them: linked canvases, then the rest. */
export function childrenOf(tree: Tree, id: string): string[] {
  const node = tree[id];
  if (!node) return [];
  return [...Object.values(node.linkedNodes ?? {}), ...node.nodes];
}

/** Every layer from the root down, in the order Layers shows them. */
export function treeOrder(tree: Tree, root = ROOT): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const walk = (id: string) => {
    if (seen.has(id) || !tree[id]) return;
    seen.add(id);
    out.push(id);
    for (const child of childrenOf(tree, id)) walk(child);
  };
  walk(root);
  return out;
}

/** A layer's parents, nearest first. */
export function ancestorsOf(tree: Tree, id: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>([id]);
  for (let at = tree[id]?.parent; at && !seen.has(at); at = tree[at]?.parent) {
    seen.add(at);
    out.push(at);
  }
  return out;
}

/** A canvas a block holds by name (a split test's arm), not a child. */
export function isLinked(tree: Tree, id: string): boolean {
  const parent = tree[id]?.parent;
  return (
    !!parent &&
    Object.values(tree[parent]?.linkedNodes ?? {}).includes(id) &&
    !tree[parent]?.nodes.includes(id)
  );
}

/**
 * The selection as one set of outermost layers in tree order: a layer whose
 * parent is selected too goes with it, and missing ones are dropped.
 */
export function tidySelection(tree: Tree, ids: Iterable<string>): string[] {
  const picked = new Set([...ids].filter((id) => tree[id]));
  const order = treeOrder(tree);
  const rank = new Map(order.map((id, index) => [id, index]));
  return [...picked]
    .filter((id) => !ancestorsOf(tree, id).some((each) => picked.has(each)))
    .sort(
      (a, b) =>
        (rank.get(a) ?? Number.MAX_SAFE_INTEGER) -
        (rank.get(b) ?? Number.MAX_SAFE_INTEGER),
    );
}

/**
 * What a drag in Layers carries: the grabbed layer alone, or, when it's
 * selected, the whole selection tidied to its outermost layers in tree
 * order, less those that stay put (`stays`: locked, say).
 */
export function dragSet(
  tree: Tree,
  grabbed: string,
  selected: readonly string[],
  stays: (id: string) => boolean,
): string[] {
  const ids = selected.includes(grabbed)
    ? tidySelection(tree, selected)
    : [grabbed];
  return ids.filter((id) => !stays(id));
}

/** Whether layers may land in `parent`: not in one of them, nor inside one. */
export function dropsInto(
  tree: Tree,
  ids: readonly string[],
  parent: string,
): boolean {
  const moving = new Set(ids);
  return ![parent, ...ancestorsOf(tree, parent)].some((id) => moving.has(id));
}

/** How far below the root a layer sits (the root is 0). */
export function depthOf(tree: Tree, id: string): number {
  return ancestorsOf(tree, id).length;
}

/** How many levels a layer holds below it (a layer alone is 0). */
export function heightOf(tree: Tree, id: string): number {
  const seen = new Set<string>();
  const walk = (at: string): number => {
    if (seen.has(at)) return 0;
    seen.add(at);
    let deepest = 0;
    for (const child of childrenOf(tree, at))
      if (tree[child]) deepest = Math.max(deepest, walk(child) + 1);
    return deepest;
  };
  return walk(id);
}

/** Where a paste may go, best first; the editor takes the first that fits. */
export type Target = { parent: string; index?: number };

/**
 * Where pasted layers may land, best first:
 * - sections (`pageLevel`) go on the page, after the section holding the
 *   selection;
 * - other layers go inside a selected container (unless it is the layer
 *   that was copied: pasting over it puts the copy next to it), then after
 *   the selection, then after each of its parents in turn;
 * - with nothing selected, into the page's last section.
 * Layers loose on the page (outside a section) are only offered when
 * `looseOnPage` (an overlay's frame holds its layers directly).
 */
export function pasteTargets(
  tree: Tree,
  options: {
    anchor: string | null;
    pageLevel: boolean;
    originals?: ReadonlySet<string>;
    isCanvas: (id: string) => boolean;
    looseOnPage?: boolean;
  },
): Target[] {
  const { anchor, pageLevel, originals, isCanvas, looseOnPage } = options;
  const root = tree[ROOT];
  if (!root) return [];
  if (pageLevel) {
    if (!anchor || anchor === ROOT) return [{ parent: ROOT }];
    const top = [anchor, ...ancestorsOf(tree, anchor)].find(
      (id) => tree[id]?.parent === ROOT,
    );
    const index = top ? root.nodes.indexOf(top) : -1;
    return [index >= 0 ? { parent: ROOT, index: index + 1 } : { parent: ROOT }];
  }
  const out: Target[] = [];
  const add = (target: Target) => {
    if (target.parent === ROOT && !looseOnPage) return;
    if (
      !out.some(
        (each) => each.parent === target.parent && each.index === target.index,
      )
    )
      out.push(target);
  };
  if (anchor && anchor !== ROOT && tree[anchor]) {
    if (isCanvas(anchor) && !originals?.has(anchor)) add({ parent: anchor });
    for (const id of [anchor, ...ancestorsOf(tree, anchor)]) {
      const parent = tree[id]?.parent;
      if (!parent) break;
      const index = tree[parent]?.nodes.indexOf(id) ?? -1;
      // A split test's arm isn't among its children: nothing goes after it.
      if (index >= 0) add({ parent, index: index + 1 });
    }
  }
  const last = root.nodes.at(-1);
  if (last && isCanvas(last)) add({ parent: last });
  add({ parent: ROOT });
  // An empty page takes a loose layer on the page itself, as Insert does.
  if (out.length === 0) out.push({ parent: ROOT });
  return out;
}

/**
 * Wraps `ids` (children of one parent) in the new layer `stackId`, which
 * takes the first one's place; they keep their order. The new layer must
 * already be in the tree (with no children), as the editor adds it first.
 */
export function groupInto(
  get: (id: string) => TreeNode | undefined,
  ids: readonly string[],
  stackId: string,
): string[] {
  const parentId = get(ids[0] ?? "")?.parent;
  const parent = parentId ? get(parentId) : undefined;
  const stack = get(stackId);
  if (!parentId || !parent || !stack) throw new Error("Nothing to group");
  const chosen = new Set(ids);
  const order = parent.nodes.filter((id) => chosen.has(id));
  if (order.length !== chosen.size)
    throw new Error("Grouped layers must share one parent");
  // Its place: after the siblings before the first grouped layer.
  const before = parent.nodes
    .slice(0, parent.nodes.indexOf(order[0] as string))
    .filter((id) => id !== stackId).length;
  const rest = parent.nodes.filter((id) => !chosen.has(id) && id !== stackId);
  rest.splice(before, 0, stackId);
  parent.nodes.splice(0, parent.nodes.length, ...rest);
  stack.parent = parentId;
  stack.nodes.splice(0, stack.nodes.length, ...order);
  for (const id of order) {
    const node = get(id);
    if (node) node.parent = stackId;
  }
  return order;
}

/**
 * Puts a group's children where it was, in its parent, and empties it; the
 * editor then drops the group itself. Returns the children it moved.
 */
export function ungroupFrom(
  get: (id: string) => TreeNode | undefined,
  id: string,
): string[] {
  const node = get(id);
  const parentId = node?.parent;
  const parent = parentId ? get(parentId) : undefined;
  if (!node || !parentId || !parent) throw new Error("Nothing to ungroup");
  const index = parent.nodes.indexOf(id);
  if (index < 0) throw new Error("Only a parent's child can be ungrouped");
  const children = [...node.nodes];
  parent.nodes.splice(index, 1, ...children);
  for (const child of children) {
    const each = get(child);
    if (each) each.parent = parentId;
  }
  node.nodes.splice(0, node.nodes.length);
  return children;
}

/**
 * The siblings' order with `ids` moved one place up (-1) or down (1) as a
 * block, or null when they're at that end already.
 */
export function moveAmongSiblings(
  siblings: readonly string[],
  ids: readonly string[],
  direction: -1 | 1,
): string[] | null {
  const chosen = new Set(ids);
  const positions = siblings
    .map((id, index) => (chosen.has(id) ? index : -1))
    .filter((index) => index >= 0);
  if (positions.length === 0 || positions.length !== chosen.size) return null;
  const next = [...siblings];
  if (direction < 0) {
    if (positions[0] === 0) return null;
    for (const index of positions) {
      const before = next[index - 1] as string;
      next[index - 1] = next[index] as string;
      next[index] = before;
    }
  } else {
    if (positions.at(-1) === siblings.length - 1) return null;
    for (const index of [...positions].reverse()) {
      const after = next[index + 1] as string;
      next[index + 1] = next[index] as string;
      next[index] = after;
    }
  }
  return next;
}

export type Box = { left: number; top: number; right: number; bottom: number };

const touches = (a: Box, b: Box) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const covers = (outer: Box, inner: Box) =>
  outer.left <= inner.left &&
  outer.right >= inner.right &&
  outer.top <= inner.top &&
  outer.bottom >= inner.bottom;

/**
 * The layers a marquee picks, all children of one parent: from the root
 * down, while it touches only one child and doesn't take it whole, it looks
 * inside that child. `boxOf` answers null for a layer it can't pick (hidden,
 * locked or not drawn).
 */
export function marqueePick(
  root: string,
  children: (id: string) => readonly string[],
  boxOf: (id: string) => Box | null,
  rect: Box,
): string[] {
  let parent = root;
  for (let guard = 0; guard < 64; guard++) {
    const hit = children(parent).filter((id) => {
      const box = boxOf(id);
      return box !== null && touches(box, rect);
    });
    if (hit.length !== 1) return hit;
    const only = hit[0] as string;
    const box = boxOf(only);
    if (!box || covers(rect, box)) return hit;
    const inner = children(only).some((id) => {
      const each = boxOf(id);
      return each !== null && touches(each, rect);
    });
    if (!inner) return hit;
    parent = only;
  }
  return [];
}

/**
 * How far an area being drawn scrolls the canvas each frame along one axis:
 * nothing until the pointer is within `edge` of a side, then faster the
 * nearer it gets, and fastest past the side.
 */
export function edgeScroll(
  pointer: number,
  start: number,
  end: number,
  edge = 32,
): number {
  const speed = (depth: number) => Math.min(24, Math.ceil(depth / 3));
  if (pointer < start + edge) return -speed(start + edge - pointer);
  if (pointer > end - edge) return speed(pointer - (end - edge));
  return 0;
}

/** The zoom steps ⌘+ and ⌘- go through, in percent. */
export const zoomLevels = [10, 25, 50, 75, 100, 150, 200, 300, 400] as const;
export const zoomRange = { min: 10, max: 400 } as const;

export function clampZoom(percent: number): number {
  return Math.min(zoomRange.max, Math.max(zoomRange.min, percent));
}

/** The next zoom step in (1) or out (-1) from any zoom, fit's included. */
export function stepZoom(percent: number, direction: -1 | 1): number {
  if (direction > 0)
    return zoomLevels.find((level) => level > percent + 0.5) ?? zoomRange.max;
  return (
    [...zoomLevels].reverse().find((level) => level < percent - 0.5) ??
    zoomRange.min
  );
}

/**
 * A wheel or pinch step's zoom: smooth, the same speed at any zoom. Kept
 * unrounded, so small pinch steps at 10% still add up.
 */
export function wheelZoom(percent: number, deltaY: number): number {
  const step = Math.max(-40, Math.min(40, deltaY));
  return clampZoom(percent * Math.exp(-step * 0.01));
}
