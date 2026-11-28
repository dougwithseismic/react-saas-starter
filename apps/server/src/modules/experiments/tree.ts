import { type PageContent, pageContentSchema } from "@repo/contracts";

// Block experiments live in the page tree: a SplitTest node whose
// props.experimentId names the experiment holds one SplitArm canvas per
// variant in its linkedNodes, keyed arm-<variantKey>.

type Node = PageContent[string];

export const armSlot = (key: string) => `arm-${key}`;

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
