/*
 * One-section split tests written by an agent (PRD 57, after PRD 52). The
 * agent reads a page's sections with get_page_text, rewrites a section's
 * text field by field, and propose_section_test turns the section into a
 * draft split test: the original as the control, one copy per variant. Only
 * text changes, so layout, links and images stay as they are. Works on the
 * editor's serialized tree, so the server and the editor share it.
 */
import { z } from "zod";
import { experimentLimits } from "./experiments.js";
import type { TextFormat } from "./inline-markdown.js";
import {
  isText,
  setTextAt,
  subtree,
  type TextTree,
  textFields,
} from "./text-fields.js";

export const sectionTestLimits = {
  // Fields read per section, and the longest text a field can hold.
  fields: 40,
  text: 2000,
  label: 120,
  // The editor's "what to try" box.
  instruction: 300,
  variants: Math.min(4, experimentLimits.variants - 1),
} as const;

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

export type SectionField = {
  key: string;
  label: string;
  text: string;
  /** "markdown" when the text is inline Markdown (PRD 97 part B). */
  format?: TextFormat;
};
export type PageSection = {
  sectionId: string;
  label: string;
  fields: SectionField[];
};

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

const nameOf = (node: { type?: { resolvedName: string } | string }) =>
  typeof node.type === "string" ? node.type : (node.type?.resolvedName ?? "");

/** What a section is called in the editor: its own name, else its block's. */
export function sectionLabel(tree: TextTree, sectionId: string) {
  const node = tree[sectionId] as
    | (SerializedNode & { custom?: { displayName?: unknown } })
    | undefined;
  if (!node) return "";
  const custom = node.custom?.displayName;
  return (
    (typeof custom === "string" && custom) ||
    node.displayName ||
    nameOf(node)
  ).slice(0, sectionTestLimits.label);
}

/** Every rewritable string in a section, with a label saying what it is. */
export function sectionFields(
  tree: TextTree,
  sectionId: string,
): SectionField[] {
  return textFields(tree, {
    ids: subtree(tree, sectionId),
    skip: notRewritten,
    isText: (text, key) =>
      text.trim().length <= sectionTestLimits.text && isText(text, key),
  })
    .slice(0, sectionTestLimits.fields)
    .map(({ key, label, text, format }) => ({
      key,
      label: label.slice(0, sectionTestLimits.label),
      text,
      ...(format ? { format } : {}),
    }));
}

/**
 * Whether a node is a section a test can wrap: on the page itself, not a
 * split test already.
 */
export function isTestableSection(tree: TextTree, id: string) {
  const node = tree[id] as SerializedNode | undefined;
  return (
    !!node &&
    node.parent === "ROOT" &&
    nameOf(node) !== "SplitTest" &&
    id !== "ROOT"
  );
}

/** The page's top-level sections with text, in order, for writing tests. */
export function pageSections(tree: TextTree): PageSection[] {
  return (tree.ROOT?.nodes ?? [])
    .filter((id) => isTestableSection(tree, id))
    .map((sectionId) => ({
      sectionId,
      label: sectionLabel(tree, sectionId),
      fields: sectionFields(tree, sectionId),
    }))
    .filter((section) => section.fields.length > 0);
}

/** The split test wrapping a section, found by the section's original id. */
export function splitTestFor(
  tree: SerializedTree,
  experimentId: string,
  sectionId?: string,
) {
  return Object.entries(tree).find(
    ([, node]) =>
      nameOf(node) === "SplitTest" &&
      node.props.experimentId === experimentId &&
      (sectionId === undefined || node.custom?.section === sectionId),
  )?.[0];
}

const freshId = () => crypto.randomUUID();

/**
 * The tree with the section replaced by a SplitTest block for the
 * experiment: arm a holds the section as it is, each later arm a copy with
 * one variant's text. The SplitTest remembers the section's id in `custom`.
 * Returns the new tree and the SplitTest's id; the input is left as it is.
 */
export function wrapInSplitTest(
  tree: SerializedTree,
  sectionId: string,
  experiment: { id: string; arms: { key: string; name: string }[] },
  variants: { fields: { key: string; text: string }[] }[],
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
      copy.nodes = (source.nodes ?? []).map(
        (child) => remap.get(child) ?? child,
      );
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
    custom: { section: sectionId },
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

/**
 * Wraps everything inside a layer (an overlay's root, PRD 88 part C) in
 * one split test: the first arm keeps the layers as they are and each
 * other arm starts as a copy with fresh ids, to edit in the editor. Its
 * linked canvases (an overlay's teaser) stay where they are. Throws when
 * there's nothing to test or a test is there already.
 */
export function wrapChildrenInSplitTest(
  tree: SerializedTree,
  parentId: string,
  experiment: { id: string; arms: { key: string; name: string }[] },
  makeId: () => string = freshId,
): { tree: SerializedTree; splitId: string } {
  const parent = tree[parentId];
  const children = parent?.nodes ?? [];
  if (!parent || children.length === 0)
    throw new Error("Add something to it before testing it");
  const inside = children.flatMap((id) => subtree(tree, id));
  if (
    inside.some((id) => {
      const type = tree[id]?.type;
      const name = typeof type === "string" ? type : type?.resolvedName;
      return name === "SplitTest";
    })
  )
    throw new Error("It has a split test already");
  const next: SerializedTree = { ...tree };
  const splitId = makeId();
  const linkedNodes: Record<string, string> = {};
  experiment.arms.forEach((arm, index) => {
    const armId = makeId();
    linkedNodes[`arm-${arm.key}`] = armId;
    let top = children;
    if (index === 0) {
      // The control keeps the layers themselves.
      for (const id of children)
        next[id] = { ...(tree[id] as SerializedNode), parent: armId };
    } else {
      const remap = new Map(inside.map((id) => [id, makeId()]));
      for (const id of inside) {
        const source = tree[id] as SerializedNode;
        const copy: SerializedNode = structuredClone(source);
        copy.parent = children.includes(id)
          ? armId
          : remap.get(source.parent ?? "");
        copy.nodes = (source.nodes ?? []).map(
          (child) => remap.get(child) ?? child,
        );
        copy.linkedNodes = Object.fromEntries(
          Object.entries(source.linkedNodes ?? {}).map(([slot, child]) => [
            slot,
            remap.get(child) ?? child,
          ]),
        );
        next[remap.get(id) as string] = copy;
      }
      top = children.map((id) => remap.get(id) as string);
    }
    next[armId] = {
      type: { resolvedName: "SplitArm" },
      isCanvas: true,
      props: {},
      displayName: "Arm",
      custom: {},
      hidden: false,
      nodes: top,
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
  next[parentId] = { ...parent, nodes: [splitId] };
  return { tree: next, splitId };
}

const fieldInput = z
  .object({
    key: z
      .string()
      .min(1)
      .max(300)
      .describe("A key from the section's fields in get_page_text"),
    text: z.string().max(sectionTestLimits.text),
  })
  .strict();

export const sectionTestInputSchema = z
  .object({
    pageId: z.string().min(1).max(200).describe("The page's id"),
    sectionId: z
      .string()
      .min(1)
      .max(200)
      .describe("The section's id, from get_page_text's sections"),
    variants: z
      .array(
        z
          .object({
            name: z
              .string()
              .trim()
              .min(1)
              .max(60)
              .describe('A short name for the arm, e.g. "Price first"'),
            fields: z
              .array(fieldInput)
              .min(1)
              .max(sectionTestLimits.fields)
              .describe(
                "The rewritten fields; fields left out keep the original text",
              ),
          })
          .strict(),
      )
      .min(1)
      .max(sectionTestLimits.variants)
      .describe("The variants to test against the section as it is"),
    goal: z
      .enum(["signup", "subscribe"])
      .default("signup")
      .describe("What counts as a conversion"),
    allocation: z
      .enum(["split", "bandit"])
      .default("split")
      .describe(
        "split shares traffic evenly; bandit sends more to the variant that's winning",
      ),
    name: z
      .string()
      .trim()
      .min(1)
      .max(experimentLimits.name)
      .optional()
      .describe("The test's name; by default the section and page"),
  })
  .strict();
export type SectionTestInput = z.input<typeof sectionTestInputSchema>;

/** What get_page_text tells an agent about writing a test. */
export const sectionTestInstructions = [
  "Pick one section and rewrite its fields; send only the fields you change, by their keys.",
  "Each variant should test one idea against the original, which stays as the control.",
  "Keep Markdown link and image addresses exactly as they are, and keep brand and product names.",
  'A field with format "markdown" is inline Markdown (**bold**, *italic*, `code`, [words](/address)): keep its marks where they still fit, and its links. Other fields are plain text, where asterisks and brackets show as typed.',
  "propose_section_test drafts the test; a person reviews it, publishes the page and starts it.",
].join(" ");
