/*
 * The text of a section, for the variant writer (PRD 52), and the split test
 * built from the variants an admin picks. Works on the editor's serialized
 * tree, so it needs no editor running and the tests can call it directly.
 */
import type { VariantWriterField, WrittenVariant } from "@repo/contracts";
import { variantWriterLimits } from "@repo/contracts";

export type SerializedNode = {
  type: { resolvedName: string } | string;
  isCanvas?: boolean;
  props: Record<string, unknown>;
  displayName?: string;
  custom?: Record<string, unknown>;
  hidden?: boolean;
  nodes: string[];
  linkedNodes: Record<string, string>;
  parent?: string | null;
};
export type SerializedTree = Record<string, SerializedNode>;

// Never text worth rewriting: links, media, styling, names of people and
// things, and facts like prices. A key here skips everything under it.
const skipped = new Set([
  "href",
  "src",
  "alt",
  "icon",
  "overlay",
  "id",
  "slug",
  "tag",
  "preset",
  "style",
  "styles",
  "motion",
  "effect",
  "fill",
  "image",
  "images",
  "imageMotion",
  "logo",
  "logos",
  "avatar",
  "variant",
  "tone",
  "theme",
  "layout",
  "align",
  "size",
  "color",
  "background",
  "kind",
  "type",
  "url",
  "target",
  "experimentId",
  "arms",
  "nav",
  "name",
  "role",
  "company",
  "placeholder",
  "anchor",
  "date",
  "price",
  "prices",
  "amount",
  "email",
  "phone",
  "value",
]);
// Text even when it's one word ("Pricing", "Start").
const texty = new Set([
  "title",
  "label",
  "heading",
  "kicker",
  "eyebrow",
  "text",
  "lead",
  "subtitle",
  "question",
  "answer",
  "quote",
  "body",
  "description",
  "caption",
  "scrollLabel",
]);

const looksLikeAddress = (text: string) =>
  /^(\/|#|https?:|mailto:|tel:)/i.test(text);

function nameOf(node: SerializedNode) {
  return typeof node.type === "string" ? node.type : node.type.resolvedName;
}

const words = (key: string) =>
  key
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .trim();

function pathLabel(path: (string | number)[]) {
  return path
    .map((part) => (typeof part === "number" ? String(part + 1) : words(part)))
    .join(" ");
}

/** The ids under a node, the node first, in reading order. */
export function subtree(tree: SerializedTree, rootId: string): string[] {
  const node = tree[rootId];
  if (!node) return [];
  return [
    rootId,
    ...(node.nodes ?? []).flatMap((id) => subtree(tree, id)),
    ...Object.values(node.linkedNodes ?? {}).flatMap((id) => subtree(tree, id)),
  ];
}

// A field is addressed as "<node id>:<prop path>", e.g. "hero:cards.0.title".
const fieldKey = (nodeId: string, path: (string | number)[]) =>
  `${nodeId}:${path.join(".")}`;
function parseFieldKey(key: string) {
  const split = key.indexOf(":");
  return { nodeId: key.slice(0, split), path: key.slice(split + 1).split(".") };
}

/** Every rewritable string in a section, with a label saying what it is. */
export function sectionText(
  tree: SerializedTree,
  rootId: string,
): VariantWriterField[] {
  const fields: VariantWriterField[] = [];
  for (const id of subtree(tree, rootId)) {
    const node = tree[id];
    if (!node || nameOf(node) === "SplitTest") continue;
    const block = node.displayName || nameOf(node);
    const walk = (value: unknown, path: (string | number)[]) => {
      if (fields.length >= variantWriterLimits.fields) return;
      // The nearest prop name: "title" for cards.0.title.
      const key = path
        .filter((part): part is string => typeof part === "string")
        .at(-1);
      if (key !== undefined && skipped.has(key)) return;
      if (typeof value === "string") {
        const text = value.trim();
        if (
          !text ||
          text.length > variantWriterLimits.text ||
          looksLikeAddress(text) ||
          !/\p{L}/u.test(text) ||
          (!texty.has(key ?? "") && !/\s/.test(text))
        )
          return;
        fields.push({
          key: fieldKey(id, path),
          label: `${block} ${pathLabel(path)}`
            .trim()
            .slice(0, variantWriterLimits.label),
          text: value,
        });
        return;
      }
      if (Array.isArray(value))
        for (const [index, item] of value.entries())
          walk(item, [...path, index]);
      else if (value && typeof value === "object")
        for (const [name, item] of Object.entries(value))
          walk(item, [...path, name]);
    };
    for (const [name, value] of Object.entries(node.props ?? {}))
      walk(value, [name]);
  }
  return fields;
}

function setAt(
  target: Record<string, unknown>,
  path: string[],
  text: string,
): void {
  let cursor: unknown = target;
  for (const part of path.slice(0, -1)) {
    if (!cursor || typeof cursor !== "object") return;
    cursor = (cursor as Record<string, unknown>)[part];
  }
  const last = path.at(-1);
  if (cursor && typeof cursor === "object" && last !== undefined)
    (cursor as Record<string, unknown>)[last] = text;
}

const freshId = () => crypto.randomUUID();

/**
 * The tree with the section replaced by a SplitTest block for the
 * experiment: arm a holds the section as it is, each later arm a copy with
 * one variant's text. Returns the new tree and the SplitTest's id.
 */
export function wrapInSplitTest(
  tree: SerializedTree,
  sectionId: string,
  experiment: { id: string; arms: { key: string; name: string }[] },
  variants: WrittenVariant[],
  makeId: () => string = freshId,
): { tree: SerializedTree; splitId: string } {
  const section = tree[sectionId];
  const parentId = section?.parent;
  const parent = parentId ? tree[parentId] : undefined;
  if (!section || !parentId || !parent)
    throw new Error("That section isn't on the page any more");
  // Only the parent changes; the arms get their own copies of the section.
  const next: SerializedTree = { ...tree };
  const ids = subtree(tree, sectionId);
  const splitId = makeId();
  const linkedNodes: Record<string, string> = {};

  experiment.arms.forEach((arm, index) => {
    const variant = index === 0 ? null : variants[index - 1];
    const armId = makeId();
    linkedNodes[`arm-${arm.key}`] = armId;
    // A copy of the section with fresh ids, so arms never share nodes.
    const remap = new Map(ids.map((id) => [id, makeId()]));
    const rewrites = new Map<string, [string[], string][]>();
    for (const field of variant?.fields ?? []) {
      const { nodeId, path } = parseFieldKey(field.key);
      rewrites.set(nodeId, [
        ...(rewrites.get(nodeId) ?? []),
        [path, field.text],
      ]);
    }
    for (const id of ids) {
      const source = tree[id] as SerializedNode;
      const copy: SerializedNode = structuredClone(source);
      copy.parent = id === sectionId ? armId : remap.get(source.parent ?? "");
      copy.nodes = source.nodes.map((child) => remap.get(child) ?? child);
      copy.linkedNodes = Object.fromEntries(
        Object.entries(source.linkedNodes ?? {}).map(([slot, child]) => [
          slot,
          remap.get(child) ?? child,
        ]),
      );
      for (const [path, text] of rewrites.get(id) ?? [])
        setAt(copy.props, path, text);
      next[remap.get(id) as string] = copy;
    }
    next[armId] = {
      type: { resolvedName: "SplitArm" },
      isCanvas: true,
      props: {},
      displayName: "Arm",
      custom: {},
      hidden: false,
      nodes: [remap.get(sectionId) as string],
      linkedNodes: {},
      parent: splitId,
    };
  });

  next[splitId] = {
    type: { resolvedName: "SplitTest" },
    isCanvas: false,
    props: { experimentId: experiment.id, arms: experiment.arms },
    displayName: "Split test",
    custom: {},
    hidden: false,
    nodes: [],
    linkedNodes,
    parent: parentId,
  };
  next[parentId] = {
    ...parent,
    nodes: parent.nodes.map((id) => (id === sectionId ? splitId : id)),
  };
  for (const id of ids) delete next[id];
  return { tree: next, splitId };
}
