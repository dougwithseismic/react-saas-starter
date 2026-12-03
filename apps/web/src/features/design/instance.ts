/*
 * One block of a page as the page map's cards draw it (PRD 107, part B):
 * the block and everything inside it, copied out of the page's draft with
 * the props the page gives it, inside what it sits in on the page (a
 * section's background, a column's width) with the rest of the page left
 * out. Plain data, tested in tests/design.test.ts.
 */
import type { PageContent } from "@repo/contracts";

type PageNode = PageContent[string];

const blankRoot: PageNode = {
  type: { resolvedName: "Page" },
  isCanvas: true,
  props: {},
  nodes: [],
  linkedNodes: {},
  parent: null,
};

/**
 * The page's own node by that id. Only its own: an id from the address
 * (`?node=constructor`, `__proto__`) never finds what every object has.
 */
const nodeIn = (content: PageContent, id: string): PageNode | undefined =>
  Object.hasOwn(content, id) ? content[id] : undefined;

/** The nodes from the root down to `nodeId`, or null when it's cut off. */
function pathTo(content: PageContent, nodeId: string): string[] | null {
  const path = [nodeId];
  let at = nodeIn(content, nodeId)?.parent ?? null;
  while (at && path.length < 200) {
    if (path.includes(at) || !nodeIn(content, at)) return null;
    path.unshift(at);
    if (at === "ROOT") return path;
    at = nodeIn(content, at)?.parent ?? null;
  }
  return null;
}

/**
 * The page's root (its background, colour and nav) holding `nodeId` inside
 * the nodes it sits in, each of those holding only the way down to it; a
 * linked canvas off that way (a column beside its column) stays, empty, so
 * the block around it lays out as on the page. Then the node's subtree: its
 * children and linked canvases (a Split test's arms), and theirs, as the
 * page has them. The node and what it's inside are shown even if the page
 * hides them; what's hidden inside it stays hidden. Null when the page has
 * no such node.
 */
export function instanceContent(
  content: PageContent,
  nodeId: string,
): PageContent | null {
  const pageRoot = nodeIn(content, "ROOT");
  if (nodeId === "ROOT") return pageRoot ? content : null;
  const node = nodeIn(content, nodeId);
  if (!node) return null;
  const root = pageRoot ?? blankRoot;
  // A node whose parents don't reach the root sits on the root itself.
  const path = (pageRoot && pathTo(content, nodeId)) || ["ROOT", nodeId];
  const out: PageContent = {};
  const done = (id: string) => Object.hasOwn(out, id);
  const hollow = (id: string, parent: string) => {
    const each = nodeIn(content, id);
    if (!each || done(id)) return;
    out[id] = {
      ...each,
      parent,
      nodes: [],
      ...(each.linkedNodes ? { linkedNodes: {} } : {}),
    };
  };
  for (let at = 0; at < path.length - 1; at += 1) {
    const id = path[at] as string;
    const next = path[at + 1] as string;
    const each = id === "ROOT" ? root : (nodeIn(content, id) as PageNode);
    const linked = Object.entries(each.linkedNodes ?? {}).filter(([, child]) =>
      nodeIn(content, child),
    );
    out[id] = {
      ...each,
      parent: id === "ROOT" ? null : (path[at - 1] as string),
      nodes: each.nodes.includes(next) || id === "ROOT" ? [next] : [],
      ...(id === "ROOT"
        ? { linkedNodes: {} }
        : each.linkedNodes
          ? { linkedNodes: Object.fromEntries(linked) }
          : {}),
      ...(id === "ROOT" ? {} : { hidden: false }),
    };
    if (id !== "ROOT")
      for (const [, child] of linked) if (child !== next) hollow(child, id);
  }
  // Depth-first, each node once: a tree that lists a node twice (which the
  // schema refuses) can't loop here.
  const stack: [string, string][] = [[nodeId, path.at(-2) as string]];
  while (stack.length > 0) {
    const [id, parent] = stack.pop() as [string, string];
    const each = nodeIn(content, id);
    if (!each || done(id)) continue;
    const linked = Object.entries(each.linkedNodes ?? {}).filter(([, child]) =>
      nodeIn(content, child),
    );
    out[id] = {
      ...each,
      parent,
      nodes: each.nodes.filter((child) => nodeIn(content, child)),
      ...(each.linkedNodes ? { linkedNodes: Object.fromEntries(linked) } : {}),
    };
    for (const child of each.nodes) stack.push([child, id]);
    for (const [, child] of linked) stack.push([child, id]);
  }
  out[nodeId] = { ...(out[nodeId] as PageNode), hidden: false };
  return out;
}

/**
 * The top of a page, for a preview that shows its first screen: the root
 * with its first `count` blocks, each with everything inside it. The rest
 * of the page is left out, so drawing it costs only what's shown.
 */
export function pageTop(content: PageContent, count: number): PageContent {
  const root = nodeIn(content, "ROOT");
  if (!root) return content;
  const kept = root.nodes.filter((id) => nodeIn(content, id)).slice(0, count);
  const out: PageContent = { ROOT: { ...root, nodes: kept } };
  const stack = [...kept];
  while (stack.length > 0) {
    const id = stack.pop() as string;
    const each = nodeIn(content, id);
    if (!each || Object.hasOwn(out, id)) continue;
    out[id] = each;
    stack.push(...each.nodes, ...Object.values(each.linkedNodes ?? {}));
  }
  return out;
}

/** How many blocks sit on the page's root. */
export const rootBlocks = (content: PageContent) =>
  nodeIn(content, "ROOT")?.nodes.length ?? 0;
