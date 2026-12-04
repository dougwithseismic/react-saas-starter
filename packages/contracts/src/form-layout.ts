/*
 * A form's layout (PRD 87, part B): the Form screen built like a page. The
 * layout is a Craft.js tree whose root holds one FormStep per step, in
 * order; each step holds its fields as FormField blocks, bound to the
 * definition by id, with any site block (an image, columns, text, a video)
 * between them. The definition stays what answers are checked against: the
 * editor derives it from the tree on save, and anything that writes the
 * definition directly (an agent, the API) is reconciled into the layout on
 * read, on save and on render, the same way everywhere.
 */
import type { z } from "zod";
import { appBlockName } from "./app-block-define.js";
import type {
  FormDefinition,
  FormField,
  FormRule,
  FormSettings,
  FormStep,
} from "./forms.js";
import {
  checkContentLinks,
  contentTreeSchema,
  experimentBlockNames,
  type PageContent,
  pageComponentNames,
} from "./pages.js";
import { lockedBlockName } from "./paywalls.js";
import { siteBlockNames } from "./site.js";

/** The form's own blocks, on top of the page's. */
export const formLayoutBlockNames = ["FormStep", "FormField"] as const;
export type FormLayoutBlockName = (typeof formLayoutBlockNames)[number];

export const formLayoutLimits = {
  /** Blocks around the questions: every element but the root, steps and fields. */
  blocks: 600,
  /**
   * Elements in all: the blocks, the root, and room for as many steps and
   * fields as a form holds (`formLimits`: 10 and 60), so fields an agent
   * adds never push a layout past what it can read. A test keeps the two
   * in step.
   */
  nodes: 600 + 1 + 10 + 60,
} as const;

// Between the fields go a page's basic and layout blocks, never a site
// section: several hold a form of their own (an email signup, a booking,
// a search), and a form can't sit inside a form. Nor a split test, nor a
// Locked block (PRD 94): a form goes to every visitor as it is.
const refused = new Set<string>([
  ...siteBlockNames,
  // A block from code (PRD 105, part C2) is a section too.
  appBlockName,
  ...experimentBlockNames,
  lockedBlockName,
]);

type Node = {
  type: { resolvedName: string };
  isCanvas?: boolean;
  props: Record<string, unknown>;
  displayName?: string;
  custom?: Record<string, unknown>;
  hidden?: boolean;
  nodes: string[];
  linkedNodes?: Record<string, string>;
  parent?: string | null;
};

/**
 * Who holds each node, from the nodes' own lists (a node's `parent` is
 * only a hint, and an old copy can get it wrong).
 */
function parentsOf(nodes: Record<string, Node>) {
  const parents = new Map<string, string>();
  for (const [id, node] of Object.entries(nodes))
    for (const child of [
      ...node.nodes,
      ...Object.values(node.linkedNodes ?? {}),
    ])
      if (!parents.has(child)) parents.set(child, id);
  return parents;
}

/** Props that are exactly `{ [key]: <an id> }`. */
const onlyId = (props: Record<string, unknown>, key: string) => {
  const keys = Object.keys(props);
  return (
    keys.length === 1 &&
    keys[0] === key &&
    typeof props[key] === "string" &&
    /^[a-z0-9]{1,16}$/i.test(props[key] as string)
  );
};

/**
 * A form's layout as stored: a page tree without site sections or tests,
 * whose root holds only steps and whose steps alone hold fields, with up
 * to `formLayoutLimits.blocks` blocks around them. Steps and fields carry
 * only their ids; the definition holds the rest.
 */
export const formLayoutSchema = contentTreeSchema(
  [...pageComponentNames, ...formLayoutBlockNames] as const,
  { nodes: formLayoutLimits.nodes, noun: "A form" },
).superRefine((nodes, ctx) => {
  const add = (message: string) => ctx.addIssue({ code: "custom", message });
  for (const node of Object.values(nodes))
    if (refused.has(node.type.resolvedName)) {
      add(`A form can't hold a ${node.type.resolvedName} block`);
      break;
    }
  const blocks = Object.entries(nodes).filter(
    ([id, node]) =>
      id !== "ROOT" &&
      !(formLayoutBlockNames as readonly string[]).includes(
        node.type.resolvedName,
      ),
  ).length;
  if (blocks > formLayoutLimits.blocks)
    add(
      `A form can hold up to ${formLayoutLimits.blocks} blocks around its fields`,
    );
  const root = nodes.ROOT;
  if (!root) return;
  if (root.props.overlay !== undefined) add("A form can't be an overlay");
  if (root.nodes.length === 0) add("A form has at least one step");
  const parents = parentsOf(nodes);
  const steps = new Set<string>();
  const fields = new Set<string>();
  const found = new Set<string>();
  const once = (message: string) => {
    if (found.has(message)) return;
    found.add(message);
    add(message);
  };
  for (const [id, node] of Object.entries(nodes)) {
    const name = node.type.resolvedName;
    const parent = parents.get(id);
    if (parent === "ROOT" && name !== "FormStep")
      once("Blocks on a form go inside one of its steps");
    if (name === "FormStep") {
      if (parent !== "ROOT") once("A step sits at the top of the form");
      if (!onlyId(node.props, "stepId")) once("A step names its step by id");
      else if (steps.has(node.props.stepId as string))
        once("A step is on the form twice");
      else steps.add(node.props.stepId as string);
      if (node.hidden) once("A step can't be hidden");
    }
    if (name === "FormField") {
      if (!parent || nodes[parent]?.type.resolvedName !== "FormStep")
        once("A field sits directly in one of the form's steps");
      if (!onlyId(node.props, "fieldId")) once("A field names its field by id");
      else if (fields.has(node.props.fieldId as string))
        once("A field is on the form twice");
      else fields.add(node.props.fieldId as string);
      if (node.nodes.length > 0) once("A field can't hold other blocks");
      if (node.hidden) once("A field can't be hidden");
    }
  }
});
export type FormLayout = z.infer<typeof formLayoutSchema>;

/** A layout as it's saved: its checks and its links (`unsafeContentLink`). */
export const formLayoutInputSchema =
  formLayoutSchema.superRefine(checkContentLinks);

/**
 * What a layout names that the definition doesn't have: a save that sends
 * both checks they agree. Empty when they do.
 */
export function formLayoutIssues(
  layout: PageContent | FormLayout,
  definition: Pick<FormDefinition, "steps">,
): string[] {
  const steps = new Set(definition.steps.map((step) => step.id));
  const fields = new Set(
    definition.steps.flatMap((step) => step.fields.map((field) => field.id)),
  );
  const issues = new Set<string>();
  for (const node of Object.values(layout as Record<string, Node>)) {
    const name = node.type.resolvedName;
    if (name === "FormStep" && !steps.has(String(node.props.stepId)))
      issues.add("The layout has a step the form doesn't");
    if (name === "FormField" && !fields.has(String(node.props.fieldId)))
      issues.add("The layout has a field the form doesn't");
  }
  return [...issues];
}

const blank = {
  displayName: "",
  custom: {},
  hidden: false,
  nodes: [] as string[],
  linkedNodes: {},
};

const stepNode = (stepId: string): Node => ({
  ...blank,
  type: { resolvedName: "FormStep" },
  isCanvas: true,
  props: { stepId },
  displayName: "FormStep",
  nodes: [],
  parent: "ROOT",
});

const fieldNode = (fieldId: string, parent: string): Node => ({
  ...blank,
  type: { resolvedName: "FormField" },
  isCanvas: false,
  props: { fieldId },
  displayName: "FormField",
  nodes: [],
  parent,
});

const rootNode = (): Node => ({
  ...blank,
  type: { resolvedName: "Page" },
  isCanvas: true,
  // The form's tone colours it; the page around it shows through.
  props: { background: "transparent", color: "var(--fm-ink)", nav: "light" },
  displayName: "Page",
  nodes: [],
  parent: null,
});

/**
 * The layout a form without one gets: its steps in order, each holding its
 * fields field for field, and nothing else.
 */
export function layoutFromDefinition(
  definition: Pick<FormDefinition, "steps">,
): FormLayout {
  return reconcileFormLayout(null, definition);
}

/**
 * The layout brought in line with the definition, which wins on what's in
 * the form and in what order:
 *
 * - a field block whose field is gone is dropped;
 * - a step block whose step is gone hands on its other blocks, so nothing
 *   between the fields is lost while the form has a step: a new step in
 *   its place takes it whole, its fields' places too (an agent that
 *   rewrote the step ids); otherwise they join the step now at its index,
 *   or the last step, before that step's own blocks if they came before
 *   them and after if not. A second block for a step joins the first;
 * - a step with no block gets one, and the steps follow the definition's
 *   order;
 * - a field with no block in its step (new, or moved from another step)
 *   appears right after the field before it, so a field added at the end
 *   appears after the last field; a new first field goes before the
 *   others, and in a step with no fields, at the end;
 * - the fields then fill the step's field places in the definition's
 *   order, so the blocks between fields stay where they are;
 * - steps and fields can't be hidden, and nothing else sits at the top.
 *
 * The same layout and definition always give the same result, and a
 * reconciled layout comes back unchanged.
 */
export function reconcileFormLayout(
  layout: PageContent | FormLayout | null | undefined,
  definition: Pick<FormDefinition, "steps">,
): FormLayout {
  const source = (layout ?? {}) as Record<string, Node>;
  const out: Record<string, Node> = {};
  const root =
    source.ROOT?.type.resolvedName === "Page" ? source.ROOT : rootNode();
  out.ROOT = { ...root, parent: null, nodes: [], linkedNodes: {} };

  // Copies a block and everything in it, without steps or fields found
  // where they can't be (they're placed again below).
  const copy = (id: string, parent: string): string | null => {
    const node = source[id];
    if (!node || id in out) return null;
    const name = node.type.resolvedName;
    if (name === "FormStep" || name === "FormField" || refused.has(name))
      return null;
    const next: Node = { ...node, parent, nodes: [], linkedNodes: {} };
    out[id] = next;
    for (const child of node.nodes) {
      const copied = copy(child, id);
      if (copied) next.nodes.push(copied);
    }
    for (const [key, child] of Object.entries(node.linkedNodes ?? {})) {
      const copied = copy(child, id);
      if (copied) (next.linkedNodes as Record<string, string>)[key] = copied;
    }
    return id;
  };

  // The blocks already there for each step and field; the first wins.
  const stepBlocks = new Map<string, string>();
  const fieldBlocks = new Map<string, string>();
  const order: { id: string; stepId: string }[] = [];
  for (const id of source.ROOT?.nodes ?? []) {
    const node = source[id];
    if (node?.type.resolvedName !== "FormStep") continue;
    const stepId = String(node.props.stepId);
    order.push({ id, stepId });
    if (!stepBlocks.has(stepId)) stepBlocks.set(stepId, id);
    for (const child of node.nodes) {
      const block = source[child];
      if (block?.type.resolvedName !== "FormField") continue;
      const fieldId = String(block.props.fieldId);
      if (!fieldBlocks.has(fieldId)) fieldBlocks.set(fieldId, child);
    }
  }

  // Where the blocks of a step that's gone (or a second block for a step)
  // go: a new step in its place takes the block whole; otherwise its
  // children join a step's own, before or after them as they stood.
  const kept = new Set(definition.steps.map((step) => step.id));
  const lastStep = definition.steps.length - 1;
  const inherited = new Map<string, string>();
  const before = new Map<string, string[]>();
  const after = new Map<string, string[]>();
  order.forEach(({ id, stepId }, at) => {
    if (kept.has(stepId) && stepBlocks.get(stepId) === id) return;
    let target = stepId;
    if (!kept.has(stepId)) {
      const step = definition.steps[Math.min(at, lastStep)];
      if (!step) return;
      target = step.id;
      if (!stepBlocks.has(target) && !inherited.has(target)) {
        inherited.set(target, id);
        return;
      }
    }
    const own = stepBlocks.get(target) ?? inherited.get(target);
    const ownAt = order.findIndex((entry) => entry.id === own);
    const list = ownAt > at ? before : after;
    list.set(target, [...(list.get(target) ?? []), id]);
  });
  const childrenOf = (ids: string[] | undefined) =>
    (ids ?? []).flatMap((id) => source[id]?.nodes ?? []);
  // New blocks take ids no block has.
  const taken = new Set(Object.keys(source));
  const claim = (base: string) => {
    let id = base;
    for (let n = 2; taken.has(id); n += 1) id = `${base}-${n}`;
    taken.add(id);
    return id;
  };

  const placed = new Set<string>();
  for (const step of definition.steps) {
    const existing = stepBlocks.get(step.id) ?? inherited.get(step.id);
    const stepBlock = existing ?? claim(`step-${step.id}`);
    const node: Node = existing
      ? {
          ...(source[existing] as Node),
          props: { stepId: step.id },
          isCanvas: true,
          hidden: false,
          parent: "ROOT",
          nodes: [],
          linkedNodes: {},
        }
      : stepNode(step.id);
    out[stepBlock] = node;
    out.ROOT.nodes.push(stepBlock);

    const want = step.fields.map((field) => field.id);
    const wanted = new Set(want);
    // The step's children as they were: its other blocks (and any it's
    // handed), and the field blocks that still belong here.
    const children: { field?: string; id: string }[] = [];
    for (const child of [
      ...childrenOf(before.get(step.id)),
      ...(existing ? (source[existing]?.nodes ?? []) : []),
      ...childrenOf(after.get(step.id)),
    ]) {
      const block = source[child];
      if (!block) continue;
      if (block.type.resolvedName === "FormField") {
        const fieldId = String(block.props.fieldId);
        if (
          wanted.has(fieldId) &&
          !placed.has(fieldId) &&
          fieldBlocks.get(fieldId) === child
        ) {
          children.push({ field: fieldId, id: child });
          placed.add(fieldId);
        }
        continue;
      }
      const copied = copy(child, stepBlock);
      if (copied) children.push({ id: copied });
    }
    // Fields with no block here go right after the field before them.
    want.forEach((fieldId, index) => {
      if (children.some((child) => child.field === fieldId)) return;
      const moved = fieldBlocks.get(fieldId);
      const id =
        moved && !placed.has(fieldId) ? moved : claim(`field-${fieldId}`);
      placed.add(fieldId);
      const before = want
        .slice(0, index)
        .reverse()
        .find((other) => children.some((child) => child.field === other));
      const at = before
        ? children.findIndex((child) => child.field === before) + 1
        : children.findIndex((child) => child.field !== undefined);
      children.splice(at === -1 ? children.length : at, 0, {
        field: fieldId,
        id,
      });
    });
    // The fields fill their places in the definition's order.
    const fieldsInOrder = children
      .filter((child) => child.field !== undefined)
      .sort(
        (a, b) =>
          want.indexOf(a.field as string) - want.indexOf(b.field as string),
      );
    let next = 0;
    for (const child of children) {
      if (child.field === undefined) {
        node.nodes.push(child.id);
        continue;
      }
      const field = fieldsInOrder[next++] as { field: string; id: string };
      const was = source[field.id];
      out[field.id] =
        was?.type.resolvedName === "FormField"
          ? {
              ...was,
              props: { fieldId: field.field },
              isCanvas: false,
              hidden: false,
              parent: stepBlock,
              nodes: [],
              linkedNodes: {},
            }
          : fieldNode(field.field, stepBlock);
      node.nodes.push(field.id);
    }
  }
  return out as FormLayout;
}

/* The editor's tree --------------------------------------------------- */

/** A step block's props in the editor: the step, without its fields. */
export type FormStepProps = {
  stepId: string;
  step?: Omit<FormStep, "fields">;
};
/** A field block's props in the editor: the whole field. */
export type FormFieldProps = { fieldId: string; field?: FormField };

/**
 * The layout as the editor holds it: each step and field block carries its
 * step or field, so editing one, moving it or undoing is one change to one
 * tree. `deriveForm` turns it back into a definition and a stored layout.
 */
export function inflateFormLayout(
  layout: PageContent | FormLayout,
  definition: Pick<FormDefinition, "steps">,
): PageContent {
  const steps = new Map(definition.steps.map((step) => [step.id, step]));
  const fields = new Map(
    definition.steps.flatMap((step) =>
      step.fields.map((field) => [field.id, field] as const),
    ),
  );
  const out: PageContent = {};
  for (const [id, node] of Object.entries(layout as PageContent)) {
    const name = node.type.resolvedName as string;
    if (name === "FormStep") {
      const step = steps.get(String(node.props.stepId));
      if (!step) continue;
      const { fields: _, ...rest } = step;
      out[id] = { ...node, props: { stepId: step.id, step: rest } };
    } else if (name === "FormField") {
      const field = fields.get(String(node.props.fieldId));
      if (!field) continue;
      out[id] = { ...node, props: { fieldId: field.id, field } };
    } else out[id] = node;
  }
  return out;
}

/** A rule without conditions on fields that aren't in the form. */
function pruned(rule: FormRule | undefined, fields: Set<string>) {
  if (!rule) return undefined;
  const conditions = rule.conditions.filter((condition) =>
    fields.has(condition.field),
  );
  if (conditions.length === rule.conditions.length) return rule;
  return conditions.length > 0 ? { ...rule, conditions } : undefined;
}

function withRule<T extends { showIf?: FormRule }>(
  item: T,
  rule: FormRule | undefined,
): T {
  if (rule === item.showIf) return item;
  const { showIf: _, ...rest } = item;
  return (rule ? { ...rest, showIf: rule } : rest) as T;
}

/**
 * The definition and the stored layout from the editor's tree: steps in
 * order, each step's fields in order, and rules without conditions on
 * fields that were deleted (undoing the delete brings them back).
 */
export function deriveForm(
  nodes: PageContent,
  settings: FormSettings,
): { definition: FormDefinition; layout: FormLayout } {
  const tree = nodes as Record<string, Node>;
  const steps: FormStep[] = [];
  for (const id of tree.ROOT?.nodes ?? []) {
    const node = tree[id];
    if (node?.type.resolvedName !== "FormStep") continue;
    const props = node.props as FormStepProps;
    const fields: FormField[] = [];
    for (const child of node.nodes) {
      const block = tree[child];
      if (block?.type.resolvedName !== "FormField") continue;
      const field = (block.props as FormFieldProps).field;
      if (field) fields.push(field);
    }
    steps.push({ ...(props.step ?? {}), id: props.stepId, fields });
  }
  const ids = new Set(steps.flatMap((step) => step.fields.map((f) => f.id)));
  const definition: FormDefinition = {
    steps: steps.map((step) =>
      withRule(
        {
          ...step,
          fields: step.fields.map((field) =>
            withRule(field, pruned(field.showIf, ids)),
          ),
        },
        pruned(step.showIf, ids),
      ),
    ),
    settings,
  };
  // Steps and fields keep only their ids; the definition holds the rest.
  const stored: Record<string, Node> = {};
  for (const [id, node] of Object.entries(tree))
    stored[id] =
      node.type.resolvedName === "FormStep"
        ? { ...node, props: { stepId: String(node.props.stepId) } }
        : node.type.resolvedName === "FormField"
          ? { ...node, props: { fieldId: String(node.props.fieldId) } }
          : node;
  return {
    definition,
    layout: reconcileFormLayout(stored as PageContent, definition),
  };
}

/** Whether a layout holds blocks besides the form's steps and fields. */
export function layoutHasBlocks(
  layout: PageContent | FormLayout | null | undefined,
) {
  if (!layout) return false;
  return Object.values(layout as Record<string, Node>).some(
    (node) =>
      !["Page", "FormStep", "FormField"].includes(node.type.resolvedName),
  );
}
