import {
  controlKey,
  type PageContent,
  pageContentSchema,
  type VariantChange,
} from "@repo/contracts";

// Block experiments live in the page tree: a SplitTest node whose
// props.experimentId names the experiment holds one SplitArm canvas per
// variant in its linkedNodes, keyed arm-<variantKey>.

type Node = PageContent[string];

export const armSlot = (key: string) => `arm-${key}`;

/** Two JSON values are equal, whatever order their keys are in. */
export function sameTree(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  // A key set to undefined is the same as a missing key, as in JSON.
  const keys = (value: Record<string, unknown>) =>
    Object.keys(value).filter((key) => value[key] !== undefined);
  const leftKeys = keys(left);
  if (leftKeys.length !== keys(right).length) return false;
  return leftKeys.every(
    (key) => Object.hasOwn(right, key) && sameTree(left[key], right[key]),
  );
}

/** Ids of the experiments SplitTest blocks in this tree link to. */
export function splitTestExperimentIds(content: unknown): string[] {
  if (!content || typeof content !== "object") return [];
  const ids = new Set<string>();
  for (const node of Object.values(content as Record<string, unknown>)) {
    const candidate = node as Partial<Node> | null;
    if (candidate?.type?.resolvedName !== "SplitTest") continue;
    const id = candidate.props?.experimentId;
    if (typeof id === "string" && id) ids.add(id);
  }
  return [...ids];
}

/**
 * The variant keys whose arm the experiment's SplitTest block holds, or null
 * when the tree has no SplitTest block for it.
 */
export function splitTestArmKeys(
  content: unknown,
  experimentId: string,
): Set<string> | null {
  if (!content || typeof content !== "object") return null;
  const nodes = content as Record<string, Partial<Node> | null>;
  const split = Object.values(nodes).find(
    (node) =>
      node?.type?.resolvedName === "SplitTest" &&
      node.props?.experimentId === experimentId,
  );
  if (!split) return null;
  const keys = new Set<string>();
  for (const [slot, id] of Object.entries(split.linkedNodes ?? {}))
    if (slot.startsWith("arm-") && nodes[id]?.type?.resolvedName === "SplitArm")
      keys.add(slot.slice(4));
  return keys;
}

function descendants(content: PageContent, id: string, into: Set<string>) {
  const node = content[id];
  if (!node || into.has(id)) return;
  into.add(id);
  for (const child of node.nodes) descendants(content, child, into);
  for (const linked of Object.values(node.linkedNodes ?? {}))
    descendants(content, linked, into);
}

export class SplitTestError extends Error {}

/**
 * Puts the winning arm's children where the SplitTest block was, and drops
 * the block, every arm and everything inside the losing arms.
 */
export function applySplitWinner(
  content: PageContent,
  experimentId: string,
  winnerKey: string,
): PageContent {
  const splitId = Object.keys(content).find((id) => {
    const node = content[id];
    return (
      node?.type.resolvedName === "SplitTest" &&
      node.props.experimentId === experimentId
    );
  });
  const split = splitId ? content[splitId] : undefined;
  if (!splitId || !split)
    throw new SplitTestError(
      "The page's draft has no split test block for this experiment",
    );
  const parentId = split.parent;
  const parent = parentId ? content[parentId] : undefined;
  if (!parentId || !parent?.nodes.includes(splitId))
    throw new SplitTestError("The split test block is not inside a section");
  const winnerArmId = split.linkedNodes?.[armSlot(winnerKey)];
  const winnerArm = winnerArmId ? content[winnerArmId] : undefined;
  if (!winnerArmId || !winnerArm)
    throw new SplitTestError(
      "The split test block has no arm for the winning variant",
    );

  const kept = winnerArm.nodes.filter((id) => content[id]);
  const removed = new Set<string>();
  descendants(content, splitId, removed);
  for (const id of kept) {
    const keep = new Set<string>();
    descendants(content, id, keep);
    for (const keepId of keep) removed.delete(keepId);
  }

  const next: PageContent = {};
  for (const [id, node] of Object.entries(content)) {
    if (removed.has(id)) continue;
    next[id] = node;
  }
  next[parentId] = {
    ...parent,
    nodes: parent.nodes.flatMap((id) => (id === splitId ? kept : [id])),
  };
  for (const id of kept) {
    const node = next[id] as Node;
    next[id] = { ...node, parent: parentId };
  }
  const checked = pageContentSchema.safeParse(next);
  if (!checked.success)
    throw new SplitTestError(
      checked.error.issues[0]?.message ?? "The result is not a valid page",
    );
  return checked.data;
}

/**
 * The tree with each SplitTest block replaced by its control arm (or its
 * first, without one): what visitors without a variant see, so a copy of
 * the page (a duplicate or a template, PRD 80) joins none of the page's
 * tests. A block that can't be resolved stays, pointing at no test.
 */
export function withoutSplitTests(content: PageContent): PageContent {
  let tree = content;
  for (const experimentId of splitTestExperimentIds(content)) {
    const keys = [...(splitTestArmKeys(tree, experimentId) ?? [])];
    const key = keys.includes(controlKey) ? controlKey : keys[0];
    if (key === undefined) continue;
    try {
      tree = applySplitWinner(tree, experimentId, key);
    } catch (error) {
      if (!(error instanceof SplitTestError)) throw error;
    }
  }
  // One that couldn't be resolved stays, but points at no test.
  for (const [id, node] of Object.entries(tree))
    if (node.type.resolvedName === "SplitTest" && node.props.experimentId)
      tree = {
        ...tree,
        [id]: { ...node, props: { ...node.props, experimentId: "" } },
      };
  return tree;
}

// ---------------------------------------------------------------------------
// What a page variant changed, and replaying it on a newer page.

const fieldNames: Record<string, string> = {
  cta: "Button",
  href: "Link",
  src: "Image",
  alt: "Alt text",
  url: "Link",
};

// "askLabel" → "Ask label".
function humanize(key: string) {
  const known = fieldNames[key];
  if (known) return known;
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** ["items", 1, "answer"] → "Items 2 › Answer". */
export function fieldLabel(path: (string | number)[]) {
  const parts: string[] = [];
  for (const segment of path) {
    if (typeof segment === "number" && parts.length > 0)
      parts[parts.length - 1] += ` ${segment + 1}`;
    else
      parts.push(
        typeof segment === "number" ? `${segment + 1}` : humanize(segment),
      );
  }
  return parts.join(" › ");
}

const shown = 80;

// Text as a reader sees it: no tags, one line, shortened.
function readable(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === "boolean") return value ? "On" : "Off";
  if (typeof value === "number") return String(value);
  if (typeof value !== "string") return undefined;
  const text = value
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return undefined;
  return text.length > shown ? `${text.slice(0, shown - 1).trimEnd()}…` : text;
}

const isPlain = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

// Every leaf under a value, by path. Empty objects and arrays are leaves.
function leaves(
  value: unknown,
  path: (string | number)[],
  into: Map<string, { path: (string | number)[]; value: unknown }>,
) {
  const entries = Array.isArray(value)
    ? value.map((item, index) => [index, item] as const)
    : isPlain(value)
      ? Object.entries(value).filter(([, item]) => item !== undefined)
      : null;
  if (!entries || entries.length === 0) {
    into.set(JSON.stringify(path), { path, value });
    return;
  }
  for (const [key, item] of entries) leaves(item, [...path, key], into);
}

const blockName = (node: Partial<Node> | undefined) =>
  node?.displayName ||
  (node?.type?.resolvedName ? humanize(node.type.resolvedName) : "Block");

// Ids in reading order from ROOT: children, then linked canvases.
function readingOrder(content: PageContent) {
  const order: string[] = [];
  const seen = new Set<string>();
  const visit = (id: string) => {
    const node = content[id];
    if (!node || seen.has(id)) return;
    seen.add(id);
    order.push(id);
    for (const child of node.nodes) visit(child);
    for (const linked of Object.values(node.linkedNodes ?? {})) visit(linked);
  };
  visit("ROOT");
  return order;
}

// Items of `a` not in a longest common subsequence with `b`: the ones that
// moved, given both hold the same items.
function movedItems(a: string[], b: string[]) {
  const table = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      (table[i] as number[])[j] =
        a[i] === b[j]
          ? ((table[i + 1] as number[])[j + 1] ?? 0) + 1
          : Math.max(
              (table[i + 1] as number[])[j] ?? 0,
              (table[i] as number[])[j + 1] ?? 0,
            );
  const kept = new Set<string>();
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      kept.add(a[i] as string);
      i++;
      j++;
    } else if (
      ((table[i + 1] as number[])[j] ?? 0) >=
      ((table[i] as number[])[j + 1] ?? 0)
    )
      i++;
    else j++;
  }
  return new Set(b.filter((id) => !kept.has(id)));
}

// One setting that changed in many places (a list reordered, say) reads as
// one change.
const leavesPerField = 1;

/**
 * The edits that turn `base` into `next`, in reading order: blocks added,
 * removed, moved, hidden or shown, and settings edited. Only the outermost
 * block added or removed is listed, not everything inside it.
 */
export function treeChanges(
  base: PageContent,
  next: PageContent,
): VariantChange[] {
  const changes: VariantChange[] = [];
  const moved = new Set<string>();
  for (const [id, node] of Object.entries(next)) {
    const before = base[id];
    if (!before) continue;
    const common = node.nodes.filter((child) => before.nodes.includes(child));
    const previous = before.nodes.filter((child) => node.nodes.includes(child));
    for (const child of movedItems(previous, common)) moved.add(child);
  }
  for (const id of readingOrder(next)) {
    const node = next[id] as Node;
    const before = base[id];
    const block = blockName(node);
    if (!before) {
      const parent = node.parent ? next[node.parent] : undefined;
      if (!node.parent || !parent || base[node.parent])
        changes.push({ kind: "added", block });
      continue;
    }
    if ((before.parent ?? null) !== (node.parent ?? null) || moved.has(id))
      changes.push({ kind: "moved", block });
    if (!!before.hidden !== !!node.hidden)
      changes.push({ kind: node.hidden ? "hidden" : "shown", block });
    const was = new Map<
      string,
      { path: (string | number)[]; value: unknown }
    >();
    const now = new Map<
      string,
      { path: (string | number)[]; value: unknown }
    >();
    leaves(before.props, [], was);
    leaves(node.props, [], now);
    const edited = new Map<
      string,
      { path: (string | number)[]; from: unknown; to: unknown }[]
    >();
    for (const key of new Set([...was.keys(), ...now.keys()])) {
      const from = was.get(key);
      const to = now.get(key);
      if (from && to && sameTree(from.value, to.value)) continue;
      const path = (to ?? from)?.path ?? [];
      const field = String(path[0] ?? "");
      const list = edited.get(field) ?? [];
      list.push({ path, from: from?.value, to: to?.value });
      edited.set(field, list);
    }
    for (const [field, list] of edited) {
      const only = list.length <= leavesPerField ? list[0] : undefined;
      if (only)
        changes.push({
          kind: "edited",
          block,
          field: fieldLabel(only.path) || "Settings",
          from: readable(only.from),
          to: readable(only.to),
        });
      else
        changes.push({
          kind: "edited",
          block,
          field: fieldLabel([field]) || "Settings",
        });
    }
  }
  for (const id of readingOrder(base)) {
    if (next[id]) continue;
    const node = base[id] as Node;
    if (node.parent && !next[node.parent]) continue;
    changes.push({ kind: "removed", block: blockName(node) });
  }
  return changes;
}

// Ours wins a clash; `clash` counts it.
function pick<T>(base: T, ours: T, theirs: T, clash: () => void): T {
  if (sameTree(ours, base)) return theirs;
  if (sameTree(theirs, base) || sameTree(ours, theirs)) return ours;
  clash();
  return ours;
}

function mergeProps(
  base: Record<string, unknown>,
  ours: Record<string, unknown>,
  theirs: Record<string, unknown>,
  clash: () => void,
) {
  const merged: Record<string, unknown> = {};
  for (const key of new Set([
    ...Object.keys(base),
    ...Object.keys(ours),
    ...Object.keys(theirs),
  ])) {
    const b = base[key];
    const o = ours[key];
    const t = theirs[key];
    const value =
      !sameTree(o, b) &&
      !sameTree(t, b) &&
      !sameTree(o, t) &&
      isPlain(b) &&
      isPlain(o) &&
      isPlain(t)
        ? mergeProps(b, o, t, clash)
        : pick(b, o, t, clash);
    if (value !== undefined) merged[key] = value;
  }
  return merged;
}

/**
 * A child list with both sides' changes: theirs, without what ours removed,
 * with what ours added after the item it followed, and in ours' order when
 * only ours reordered.
 */
function mergeList(
  base: string[],
  ours: string[],
  theirs: string[],
  clash: () => void,
) {
  if (sameTree(ours, base)) return theirs;
  if (sameTree(theirs, base)) return ours;
  const removed = new Set(base.filter((id) => !ours.includes(id)));
  const result = theirs.filter((id) => !removed.has(id));
  for (const [at, id] of ours.entries()) {
    if (base.includes(id) || result.includes(id)) continue;
    let index = 0;
    for (let i = at - 1; i >= 0; i--) {
      const found = result.indexOf(ours[i] as string);
      if (found >= 0) {
        index = found + 1;
        break;
      }
    }
    result.splice(index, 0, id);
  }
  const inAll = (id: string) =>
    base.includes(id) && ours.includes(id) && theirs.includes(id);
  const oursOrder = ours.filter(inAll);
  const baseOrder = base.filter(inAll);
  const theirsOrder = theirs.filter(inAll);
  if (!sameTree(oursOrder, baseOrder)) {
    if (sameTree(theirsOrder, baseOrder)) {
      let next = 0;
      return result.map((id) =>
        inAll(id) ? (oursOrder[next++] as string) : id,
      );
    }
    clash();
  }
  return result;
}

function mergeNode(
  base: Node,
  ours: Node,
  theirs: Node,
  clash: () => void,
): Node {
  const merged: Node = {
    ...theirs,
    type: pick(base.type, ours.type, theirs.type, clash),
    props: mergeProps(base.props, ours.props, theirs.props, clash),
    nodes: mergeList(base.nodes, ours.nodes, theirs.nodes, clash),
  };
  const linked = mergeProps(
    base.linkedNodes ?? {},
    ours.linkedNodes ?? {},
    theirs.linkedNodes ?? {},
    clash,
  ) as Record<string, string>;
  if (Object.keys(linked).length || ours.linkedNodes || theirs.linkedNodes)
    merged.linkedNodes = linked;
  for (const key of [
    "hidden",
    "parent",
    "displayName",
    "isCanvas",
    "custom",
  ] as const) {
    const value = pick(base[key], ours[key], theirs[key], clash);
    if (value === undefined) delete merged[key];
    else (merged as Record<string, unknown>)[key] = value;
  }
  return merged;
}

export class MergeError extends Error {}

/**
 * Replays the edits `ours` made to `base` on top of `theirs`, a newer
 * version of the same page. Where both changed the same thing differently,
 * ours is kept and counted in `conflicts`.
 */
export function mergeTrees(
  base: PageContent,
  ours: PageContent,
  theirs: PageContent,
): { content: PageContent; conflicts: number } {
  let conflicts = 0;
  const clash = () => {
    conflicts++;
  };
  const merged: Record<string, Node> = {};
  for (const id of new Set([
    ...Object.keys(base),
    ...Object.keys(ours),
    ...Object.keys(theirs),
  ])) {
    const b = base[id];
    const o = ours[id];
    const t = theirs[id];
    let node: Node | undefined;
    if (sameTree(o, b)) node = t;
    else if (sameTree(t, b) || sameTree(o, t)) node = o;
    else if (b && o && t) node = mergeNode(b, o, t, clash);
    else {
      // Removed on one side and changed on the other, or added on both.
      clash();
      node = o;
    }
    if (node) merged[id] = node;
  }
  // Each node once, under the parent that reaches it first from ROOT;
  // anything no longer reachable goes.
  const tidy: PageContent = {};
  const visit = (id: string, parent: string | null) => {
    const node = merged[id];
    if (!node || tidy[id]) return false;
    const copy: Node = { ...node, parent, nodes: [] };
    tidy[id] = copy;
    copy.nodes = node.nodes.filter((child) => visit(child, id));
    if (node.linkedNodes)
      copy.linkedNodes = Object.fromEntries(
        Object.entries(node.linkedNodes).filter(([, child]) =>
          visit(child, id),
        ),
      );
    return true;
  };
  visit("ROOT", null);
  const checked = pageContentSchema.safeParse(tidy);
  if (!checked.success)
    throw new MergeError(
      checked.error.issues[0]?.message ?? "The result is not a valid page",
    );
  return { content: checked.data, conflicts };
}
