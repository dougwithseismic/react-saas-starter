/*
 * The text of a section, for the variant writer (PRD 52), and the split test
 * built from the variants an admin picks. Works on the editor's serialized
 * tree, so it needs no editor running and the tests can call it directly.
 */
import {
  isText,
  setTextAt,
  subtree,
  textFields,
  type VariantWriterField,
  variantWriterLimits,
  type WrittenVariant,
} from "@repo/contracts";

export { subtree };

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

// Never rewritten for a test, though a translation changes them: image
// descriptions, media, people's roles and form placeholders.
const notRewritten = [
  "alt",
  "image",
  "images",
  "logo",
  "logos",
  "avatar",
  "role",
  "placeholder",
];

/** Every rewritable string in a section, with a label saying what it is. */
export function sectionText(
  tree: SerializedTree,
  rootId: string,
): VariantWriterField[] {
  return textFields(tree, {
    ids: subtree(tree, rootId),
    skip: notRewritten,
    isText: (text, key) =>
      text.trim().length <= variantWriterLimits.text && isText(text, key),
  })
    .slice(0, variantWriterLimits.fields)
    .map(({ key, label, text }) => ({
      key,
      label: label.slice(0, variantWriterLimits.label),
      text,
    }));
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
      // The variant's text, by the field keys of the original nodes.
      for (const field of variant?.fields ?? [])
        if (field.key.startsWith(`${id}:`))
          setTextAt({ [id]: copy }, field.key, field.text);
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
