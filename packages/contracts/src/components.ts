/*
 * Reusable components with variants (PRD 78). A component is a main tree,
 * the props its instances set and its variants (named sets of overrides on
 * the main). A page holds instances by reference; what an instance shows is
 * built here, in this order: the main, then its variant's overrides, then
 * the instance's prop values, then its own overrides. The editor, the server
 * (which renders instances as plain layers) and PRD 109's agent variants all
 * build on these shapes.
 */
import { z } from "zod";
import {
  type ComponentInstance,
  type ComponentOverride,
  componentInstanceBlock,
  componentInstanceSchema,
  componentLimits,
  componentOverrideSchema,
  isOverridePath,
} from "./component-instance.js";
import { embedIssue } from "./embeds.js";
import {
  buttonVariants,
  layoutIssues,
  primitiveNames,
  type Styles,
  styleStates,
} from "./layout.js";
import { mediaRestoredSchema } from "./media.js";
import {
  experimentBlockNames,
  type PageContent,
  pageContentSchema,
  unsafeContentLink,
  unsafeProps,
} from "./pages.js";
import { lockBlockNames } from "./paywalls.js";
import { sitePartBlockNames } from "./site.js";
import { discountCodeBlockName } from "./store-promos.js";
import {
  parseFieldKey,
  setTextAt,
  settingKeys,
  subtree,
  type TextField,
  type TextTree,
  textFields,
} from "./text-fields.js";
import { sameTree } from "./tree-diff.js";

export * from "./component-instance.js";

type Tree = PageContent;
type TreeNode = Tree[string];

/* Shapes ------------------------------------------------------------------ */

export const componentPropKinds = [
  "text",
  "richtext",
  "image",
  "link",
  "colour",
  "toggle",
  "option",
] as const;
export type ComponentPropKind = (typeof componentPropKinds)[number];

export const variantIdPattern = /^[A-Za-z0-9_-]{1,40}$/;
const propKeyPattern = /^[a-z][a-zA-Z0-9]{0,39}$/;

/**
 * A setting of an inner layer the main exposes by name ("Title", "Button
 * link"), which each instance sets as a plain field. `layer` and `prop` say
 * where its value goes, as an override's do.
 */
export const componentPropSchema = z.strictObject({
  key: z
    .string()
    .regex(propKeyPattern, "A prop's key is letters and digits, like title"),
  label: z.string().trim().min(1, "Name the prop").max(componentLimits.label),
  kind: z.enum(componentPropKinds),
  layer: z.string().min(1).max(100),
  prop: z.string().refine(isOverridePath, "A prop names a setting by its path"),
  /** Applied with the main, before any variant; the editor leaves it out. */
  default: z.unknown().optional(),
  /** The choices of an `option` prop. */
  options: z
    .array(z.string().min(1).max(60))
    .max(componentLimits.options)
    .optional(),
});
export type ComponentProp = {
  key: string;
  label: string;
  kind: ComponentPropKind;
  layer: string;
  prop: string;
  default?: unknown;
  options?: string[];
};

/**
 * A named set of overrides on the main ("Secondary", "Compact"). The main's
 * own tree is Default, which isn't listed. A draft variant shows only in the
 * editor (and PRD 108's workshop) until it's published; `note` is why it was
 * made, as PRD 109's agent variants say.
 */
export const componentVariantSchema = z.strictObject({
  id: z
    .string()
    .regex(variantIdPattern, "A variant's id is letters and digits"),
  name: z.string().trim().min(1, "Name the variant").max(componentLimits.name),
  overrides: z.array(componentOverrideSchema).max(componentLimits.overrides),
  draft: z.boolean(),
  note: z.string().max(componentLimits.note).optional(),
});
export type ComponentVariant = {
  id: string;
  name: string;
  overrides: ComponentOverride[];
  draft: boolean;
  note?: string;
};

/** Blocks a component can't hold, and why, in words for the editor. */
const refusedBlocks: ReadonlyMap<string, string> = new Map([
  ...sitePartBlockNames.map((name) => [name, "the header or footer"] as const),
  ...experimentBlockNames.map((name) => [name, "a split test"] as const),
  ...lockBlockNames.map((name) => [name, "members-only content"] as const),
  ["InPlaceOverlay", "an overlay's spot"],
  // Only an overlay's own gets its code from the server (PRD 95, part C).
  [discountCodeBlockName, "a discount code"],
]);

/** The blocks a component can't hold (the editor's Insert leaves them out). */
export const componentRefusedBlocks: ReadonlySet<string> = new Set(
  refusedBlocks.keys(),
);

/**
 * Why a tree can't be a component's, or null. Its ROOT is a Page holding one
 * layer, the main, which isn't another component's instance (one can be
 * inside it, part B2), and none of its layers is a header, footer, split
 * test, members-only block or overlay spot.
 */
export function componentTreeIssue(
  tree: Record<string, { type: { resolvedName: string }; nodes: string[] }>,
): string | null {
  const root = tree.ROOT;
  if (root?.nodes.length !== 1)
    return "A component is one layer, with what's inside it";
  if (Object.keys(tree).length > componentLimits.nodes)
    return `A component can hold up to ${componentLimits.nodes} layers`;
  if (
    tree[root.nodes[0] as string]?.type.resolvedName === componentInstanceBlock
  )
    return "A component's main can't be another component. Put the instance inside a layer";
  for (const node of Object.values(tree)) {
    const refused = refusedBlocks.get(node.type.resolvedName);
    if (refused) return `A component can't hold ${refused}`;
  }
  return null;
}

/** A component's tree: page content with one layer, the main, at ROOT. */
export const componentTreeSchema = pageContentSchema.superRefine(
  (tree, ctx) => {
    const issue = componentTreeIssue(tree);
    if (issue) ctx.addIssue({ code: "custom", message: issue });
    if (tree.ROOT?.props.overlay !== undefined)
      ctx.addIssue({ code: "custom", message: "A component isn't an overlay" });
  },
);

/**
 * Why a variant can't have this name among the others, or null: the editor's
 * message as you type, and the server's when one gets through.
 */
export function variantNameIssue(
  name: string,
  variants: readonly Pick<ComponentVariant, "id" | "name">[],
  ownId?: string,
): string | null {
  const trimmed = name.trim();
  if (!trimmed) return "Name the variant";
  if (trimmed.length > componentLimits.name)
    return `Use up to ${componentLimits.name} characters`;
  const lower = trimmed.toLowerCase();
  if (lower === "default")
    return "Default is the main itself. Pick another name.";
  if (
    variants.some(
      (each) => each.id !== ownId && each.name.trim().toLowerCase() === lower,
    )
  )
    return `There's a variant called ${trimmed} already`;
  return null;
}

/**
 * `name`, or "name 2", "name 3"…: the first that nothing in `taken` has, in
 * any case, kept to a name's length. For a new component or variant, and a
 * variant whose name a restored one took.
 */
export function freeName(
  name: string,
  taken: readonly { name: string }[],
): string {
  const used = new Set(taken.map((each) => each.name.trim().toLowerCase()));
  const base = name.trim() || "Component";
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? "" : ` ${n}`;
    const next = `${base.slice(0, componentLimits.name - suffix.length).trimEnd()}${suffix}`;
    if (!used.has(next.toLowerCase())) return next;
  }
}

/** What a component's draft, or its published copy, holds. */
export type ComponentData = {
  tree: Tree;
  props: ComponentProp[];
  variants: ComponentVariant[];
};

export const componentDataSchema = z
  .strictObject({
    tree: componentTreeSchema,
    props: z.array(componentPropSchema).max(componentLimits.props),
    variants: z.array(componentVariantSchema).max(componentLimits.variants),
  })
  .superRefine((data, ctx) => {
    const keys = new Set<string>();
    for (const prop of data.props) {
      if (keys.has(prop.key))
        ctx.addIssue({
          code: "custom",
          message: `Two props share the key ${prop.key}`,
        });
      keys.add(prop.key);
      if (prop.kind === "option" && !prop.options?.length)
        ctx.addIssue({
          code: "custom",
          message: `Give the ${prop.label} prop its choices`,
        });
    }
    data.variants.forEach((variant, at) => {
      const before = data.variants.slice(0, at);
      const issue = before.some((each) => each.id === variant.id)
        ? `Two variants share the id ${variant.id}`
        : variantNameIssue(variant.name, before);
      if (issue) ctx.addIssue({ code: "custom", message: issue });
    });
  });

/** A component as the editor and agents see it: its draft. */
export const siteComponentSchema = z.object({
  id: z.string(),
  name: z.string(),
  tree: pageContentSchema,
  props: z.array(componentPropSchema),
  variants: z.array(componentVariantSchema),
  updatedAt: z.string(),
  updatedBy: z.string().nullable(),
  publishedAt: z.string().nullable(),
  /** The draft differs from what live pages show (true before publishing). */
  hasUnpublishedChanges: z.boolean(),
});
export type SiteComponent = z.infer<typeof siteComponentSchema>;

/**
 * The component after one of its versions was restored into its draft,
 * with what became of the library files that version names (PRD 131).
 */
export const restoredComponentSchema = siteComponentSchema.extend({
  media: mediaRestoredSchema.optional(),
});
export type RestoredComponent = z.infer<typeof restoredComponentSchema>;

export const componentUsageLimits = { instances: 100 } as const;

/** A page an instance of the component is on. */
export const componentUsageSchema = z.object({
  id: z.string(),
  title: z.string(),
  /** Its address on the site, or null for one without (the header). */
  path: z.string().nullable(),
  /** Instances in the page's draft. */
  instances: z.number().int(),
  /** Of those, how many show each variant, by its id (Default isn't listed). */
  variants: z.record(z.string(), z.number().int()),
  /**
   * The draft's instances in the page's order (the first
   * `componentUsageLimits.instances`): each one's layer id, to open the
   * page at it, and the variant it shows (null: Default).
   */
  instancesAt: z
    .array(z.object({ id: z.string(), variant: z.string().nullable() }))
    .default([]),
  /** Its published copy holds an instance, so a publish changes it. */
  live: z.boolean(),
});
export type ComponentUsage = z.infer<typeof componentUsageSchema>;

/**
 * Where else the component shows, besides pages: split tests' variants (a
 * running or finished test's change what visitors see when it's published,
 * a draft test's don't yet), audiences' content and page templates.
 */
export const componentElsewhereSchema = z.object({
  liveTests: z.number().int(),
  draftTests: z.number().int(),
  audiences: z.number().int(),
  templates: z.number().int(),
});
export type ComponentElsewhere = z.infer<typeof componentElsewhereSchema>;

/** A component held nowhere besides pages. */
export const nothingElsewhere: ComponentElsewhere = Object.freeze({
  liveTests: 0,
  draftTests: 0,
  audiences: 0,
  templates: 0,
});

/**
 * A component whose main holds an instance of this one (part B2): in its
 * draft (`instances` of them) or only in its published copy (none).
 */
export const componentInsideSchema = z.object({
  id: z.string(),
  name: z.string(),
  instances: z.number().int(),
  /** Its published copy holds one, so live pages showing it show this. */
  live: z.boolean(),
});
export type ComponentInside = z.infer<typeof componentInsideSchema>;

export const componentListSchema = z.object({
  components: z.array(
    siteComponentSchema.extend({
      usage: z.array(componentUsageSchema),
      elsewhere: componentElsewhereSchema,
      /** The components it's inside, by name. */
      inside: z.array(componentInsideSchema).default([]),
    }),
  ),
});
export type ComponentList = z.infer<typeof componentListSchema>;

const componentNameSchema = z
  .string()
  .trim()
  .min(1, "Name the component")
  .max(componentLimits.name, `Use up to ${componentLimits.name} characters`);

export const componentCreateSchema = z.object({
  name: componentNameSchema,
  tree: componentTreeSchema,
  props: z.array(componentPropSchema).max(componentLimits.props).default([]),
  variants: z
    .array(componentVariantSchema)
    .max(componentLimits.variants)
    .default([]),
});
export type ComponentCreate = z.input<typeof componentCreateSchema>;

/**
 * One variant's change, by id, so an edit to it leaves the others as the
 * server has them (a publish may have made one ready since the editor
 * loaded the draft): the fields given replace its own, `index` moves it
 * there, and `remove` deletes it. A variant the draft doesn't have is added
 * at the end, and needs its name, overrides and `draft`.
 */
export const componentVariantPatchSchema = z.strictObject({
  id: componentVariantSchema.shape.id,
  name: componentVariantSchema.shape.name.optional(),
  overrides: componentVariantSchema.shape.overrides.optional(),
  draft: z.boolean().optional(),
  note: componentVariantSchema.shape.note,
  index: z.number().int().min(0).max(componentLimits.variants).optional(),
  remove: z.literal(true).optional(),
});
export type ComponentVariantPatch = z.infer<typeof componentVariantPatchSchema>;

/**
 * `variants` with one variant's change made (`componentVariantPatchSchema`),
 * or null when it names a variant they don't have and isn't a whole one to
 * add: deleted elsewhere.
 */
export function patchVariants(
  variants: readonly ComponentVariant[],
  { id, index, remove, ...fields }: ComponentVariantPatch,
): ComponentVariant[] | null {
  if (remove) return variants.filter((variant) => variant.id !== id);
  const given = Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined),
  ) as Partial<ComponentVariant>;
  let next: ComponentVariant[];
  if (variants.some((variant) => variant.id === id))
    next = variants.map((variant) =>
      variant.id === id ? { ...variant, ...given } : variant,
    );
  else if (
    given.name !== undefined &&
    given.overrides !== undefined &&
    given.draft !== undefined
  )
    next = [
      ...variants,
      {
        id,
        name: given.name,
        overrides: given.overrides,
        draft: given.draft,
        ...(given.note !== undefined ? { note: given.note } : {}),
      },
    ];
  else return null;
  if (index === undefined) return next;
  const from = next.findIndex((variant) => variant.id === id);
  const [moved] = next.splice(from, 1);
  if (moved) next.splice(Math.min(index, next.length), 0, moved);
  return next;
}

/**
 * A change to a component's draft. Props and variant overrides whose layer
 * is gone stay in the draft, so an undo brings them back; a publish drops
 * them. `variant` changes one variant and leaves the rest as they are
 * (`variants` replaces them all). `baseUpdatedAt` works as a page's does:
 * a draft changed since, by a save or a publish, is refused with CONFLICT.
 */
export const componentUpdateSchema = z
  .object({
    name: componentNameSchema,
    tree: componentTreeSchema,
    props: z.array(componentPropSchema).max(componentLimits.props),
    variants: z.array(componentVariantSchema).max(componentLimits.variants),
    variant: componentVariantPatchSchema,
  })
  .partial()
  .extend({ baseUpdatedAt: z.string().datetime({ offset: true }).optional() })
  .refine(
    ({ baseUpdatedAt: _, ...change }) => Object.keys(change).length > 0,
    "Nothing to change",
  )
  .refine(
    ({ variants, variant }) => !(variants && variant),
    "Send all the variants or one variant's change, not both",
  );
export type ComponentUpdate = z.infer<typeof componentUpdateSchema>;

/**
 * A component's publish: its draft variants to publish with it, by id, and
 * the draft forms (PRD 88) its layers show, to publish in the same go.
 */
export const componentPublishSchema = z.strictObject({
  variants: z
    .array(z.string().min(1).max(100))
    .max(componentLimits.variants)
    .optional(),
  forms: z.array(z.string().min(1).max(200)).max(20).optional(),
});
export type ComponentPublish = z.infer<typeof componentPublishSchema>;

/** Apply (PRD 109): a variant becomes the draft's main. */
export const componentApplySchema = z.strictObject({
  baseUpdatedAt: z.string().datetime({ offset: true }).optional(),
});

/** What Detach all and delete changed. */
export const componentDeletedSchema = z.object({
  pages: z.array(z.object({ id: z.string(), title: z.string() })),
  instances: z.number().int(),
  /** Split tests, audiences and templates whose copies were detached too. */
  elsewhere: componentElsewhereSchema,
  /** Components whose mains held one, detached in them too (part B2). */
  inside: z.array(z.object({ id: z.string(), name: z.string() })).default([]),
});
export type ComponentDeleted = z.infer<typeof componentDeletedSchema>;

/** Component publishes kept per component, as page versions (PRD 81). */
export const componentVersionLimits = { keep: 100 };
export const componentVersionSummarySchema = z.object({
  id: z.string(),
  number: z.number().int(),
  name: z.string(),
  createdAt: z.string(),
  publishedBy: z.string().nullable(),
});
export type ComponentVersionSummary = z.infer<
  typeof componentVersionSummarySchema
>;
export const componentVersionListSchema = z.object({
  versions: z.array(componentVersionSummarySchema),
});
export const componentVersionSchema = componentVersionSummarySchema.extend({
  tree: pageContentSchema,
  props: z.array(componentPropSchema),
  variants: z.array(componentVariantSchema),
});
export type ComponentVersion = z.infer<typeof componentVersionSchema>;

/* Building what an instance shows ---------------------------------------- */

/** The main layer's id: the one layer ROOT holds. */
export function mainLayerOf(tree: Tree): string | null {
  return tree.ROOT?.nodes[0] ?? null;
}

/**
 * The width, in a page's pixels, the main had on the page it was made
 * from, kept in ROOT's custom: its own canvas and the Insert panel draw it
 * that wide (never wider than the page), as it looked there. None for a
 * section, which takes the page's width, or a main an agent made.
 */
export function componentWidth(tree: Tree): number | undefined {
  const width = tree.ROOT?.custom?.width;
  return typeof width === "number" && width >= 1 && width <= 4000
    ? width
    : undefined;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The value at a dot path in a layer's props ("style.desktop.color"). */
export function readPath(props: unknown, path: string): unknown {
  let value = props;
  for (const part of path.split(".")) {
    if (Array.isArray(value)) value = value[Number(part)];
    else if (isRecord(value) && Object.hasOwn(value, part)) value = value[part];
    else return undefined;
  }
  return value;
}

/**
 * `props` with the value at `path` set, copying only what it passes
 * through; null removes a key. A list index past the end, or a path through
 * a string or number, leaves the props as they were.
 */
function writePath(
  props: Record<string, unknown>,
  parts: string[],
  value: unknown,
): Record<string, unknown> | null {
  const [head, ...rest] = parts as [string, ...string[]];
  const write = (container: unknown): unknown => {
    if (rest.length === 0) return value;
    if (container === undefined || container === null)
      return writePath({}, rest, value);
    if (Array.isArray(container)) return writeList(container, rest, value);
    return isRecord(container) ? writePath(container, rest, value) : null;
  };
  if (rest.length === 0 && value === null) {
    const { [head]: _, ...without } = props;
    return without;
  }
  const next = write(props[head]);
  return next === null ? null : { ...props, [head]: next };
}
function writeList(
  list: unknown[],
  parts: string[],
  value: unknown,
): unknown[] | null {
  const [head, ...rest] = parts as [string, ...string[]];
  const index = Number(head);
  if (!Number.isInteger(index) || index < 0 || index >= list.length)
    return null;
  const item = list[index];
  const next =
    rest.length === 0
      ? value
      : Array.isArray(item)
        ? writeList(item, rest, value)
        : isRecord(item)
          ? writePath(item, rest, value)
          : null;
  if (next === null) return null;
  const copy = [...list];
  copy[index] = next;
  return copy;
}

/**
 * Whether a value may replace what's there (or null, to unset it): a
 * string, number or switch only by its own kind, a list by a list, a set of
 * settings by a set. Where the main has nothing (or null), any value goes,
 * as a page's own layer can hold it: the layer is then checked as a saved
 * page's is (`layerOk`). (An instance's prop values are checked by the
 * prop's kind, `valueFits`, before they get here.)
 */
function fits(current: unknown, value: unknown) {
  if (value === null) return true;
  if (current === undefined || current === null) return true;
  if (Array.isArray(current)) return Array.isArray(value);
  if (isRecord(current)) return isRecord(value);
  return typeof value === typeof current;
}

/** Whether a layer's settings pass the checks a saved page's do. */
function layerOk(node: TreeNode) {
  return (
    layoutIssues(node.type.resolvedName, node.props).length === 0 &&
    !embedIssue(node.type.resolvedName, node.props) &&
    !unsafeProps(node.props)
  );
}

export type Applied = {
  tree: Tree;
  /** Overrides whose layer isn't in the tree any more. */
  dropped: ComponentOverride[];
  /** Overrides left out because the layer would fail a page's checks. */
  refused: ComponentOverride[];
};

/**
 * The tree with each override applied in turn. One whose layer is gone is
 * dropped; a layer whose overrides would break a page's checks (an unsafe
 * link, a style the editor can't draw) keeps its settings, and its overrides
 * come back refused.
 */
export function applyOverrides(
  tree: Tree,
  overrides: readonly ComponentOverride[],
): Applied {
  const out: Tree = { ...tree };
  const dropped: ComponentOverride[] = [];
  const refused: ComponentOverride[] = [];
  const touched = new Map<string, ComponentOverride[]>();
  for (const override of overrides) {
    const node = out[override.layer];
    if (!node || override.layer === "ROOT" || !isOverridePath(override.prop)) {
      dropped.push(override);
      continue;
    }
    // Which component a layer inside is an instance of is the main's own:
    // swapped by an override, it could hold what the nesting check never
    // saw (part B2).
    if (
      node.type.resolvedName === componentInstanceBlock &&
      override.prop.split(".")[0] === "component"
    ) {
      refused.push(override);
      continue;
    }
    let next: TreeNode | null = null;
    if (override.prop === "hidden") {
      if (override.value === null || typeof override.value === "boolean")
        next = { ...node, hidden: override.value === true };
    } else if (fits(readPath(node.props, override.prop), override.value)) {
      const props = writePath(
        node.props,
        override.prop.split("."),
        override.value,
      );
      if (props) next = { ...node, props };
    }
    if (!next) {
      refused.push(override);
      continue;
    }
    out[override.layer] = next;
    touched.set(override.layer, [
      ...(touched.get(override.layer) ?? []),
      override,
    ]);
  }
  for (const [layer, list] of touched) {
    const node = out[layer] as TreeNode;
    if (layerOk(node)) continue;
    out[layer] = tree[layer] as TreeNode;
    refused.push(...list);
  }
  return { tree: out, dropped, refused };
}

/** A variant an instance may show: never a draft one on a live page. */
export function variantFor(
  data: Pick<ComponentData, "variants">,
  id: string | null,
  options: { drafts: boolean },
): ComponentVariant | null {
  if (id === null) return null;
  return (
    data.variants.find(
      (variant) => variant.id === id && (options.drafts || !variant.draft),
    ) ?? null
  );
}

/**
 * Whether a value is the prop's kind: a switch for a toggle, one of its
 * choices for an option, text for the rest. A value of another shape (a
 * list where words go) is never applied, whatever the main has there.
 */
export function valueFits(prop: ComponentProp, value: unknown) {
  if (prop.kind === "toggle") return typeof value === "boolean";
  if (prop.kind === "option")
    return typeof value === "string" && !!prop.options?.includes(value);
  return typeof value === "string";
}

/**
 * The props whose layer is in the main. One whose layer was removed stays
 * in the draft (an undo brings the layer back) until the component is
 * published, but sets nothing and isn't offered.
 */
export const activeProps = (data: Pick<ComponentData, "tree" | "props">) =>
  data.props.filter((prop) => prop.layer !== "ROOT" && !!data.tree[prop.layer]);

/** An instance's prop values as overrides, by each prop's layer and path. */
export function valueOverrides(
  props: readonly ComponentProp[],
  values: Record<string, unknown>,
): ComponentOverride[] {
  return props.flatMap((prop) =>
    Object.hasOwn(values, prop.key) &&
    values[prop.key] !== undefined &&
    (values[prop.key] === null || valueFits(prop, values[prop.key]))
      ? [{ layer: prop.layer, prop: prop.prop, value: values[prop.key] }]
      : [],
  );
}

/** The main with its props' defaults and a variant's overrides applied. */
export function variantTree(
  data: ComponentData,
  variant: ComponentVariant | null,
): Tree {
  const defaults = activeProps(data).flatMap((prop) =>
    prop.default === undefined || !valueFits(prop, prop.default)
      ? []
      : [{ layer: prop.layer, prop: prop.prop, value: prop.default }],
  );
  return applyOverrides(data.tree, [...defaults, ...(variant?.overrides ?? [])])
    .tree;
}

/**
 * A draft with one variant made the main (PRD 109's Apply): its overrides
 * written into the main's layers, and a prop whose setting it changes
 * defaulting to the variant's value, so Default looks as the variant did.
 * A draft variant goes, as it's the main now; a published one stays, since
 * live pages may show it. Null when the draft has no such variant.
 */
export function applyVariant(
  data: ComponentData,
  variantId: string,
): ComponentData | null {
  const variant = data.variants.find((each) => each.id === variantId);
  if (!variant) return null;
  const { tree, dropped, refused } = applyOverrides(
    data.tree,
    variant.overrides,
  );
  const applied = new Map(
    variant.overrides
      .filter((each) => !dropped.includes(each) && !refused.includes(each))
      .map((each) => [`${each.layer} ${each.prop}`, each.value]),
  );
  const props = data.props.map((prop) => {
    const key = `${prop.layer} ${prop.prop}`;
    if (!applied.has(key) || prop.default === undefined) return prop;
    const value = applied.get(key);
    const { default: _, ...rest } = prop;
    return value !== null && valueFits(prop, value)
      ? { ...rest, default: value }
      : rest;
  });
  return {
    tree,
    props,
    variants: variant.draft
      ? data.variants.filter((each) => each.id !== variantId)
      : data.variants,
  };
}

export type Resolved = Applied & {
  /** The variant shown: null when it's Default, or one it can't show. */
  variant: ComponentVariant | null;
};

/**
 * What an instance shows: the main, then its variant's overrides, then its
 * prop values, then its own overrides. `dropped` and `refused` are the
 * instance's own; a value whose prop is gone is just not used.
 */
export function resolveInstance(
  data: ComponentData,
  instance: Pick<ComponentInstance, "variant" | "values" | "overrides">,
  options: { drafts: boolean },
): Resolved {
  const variant = variantFor(data, instance.variant ?? null, options);
  const base = variantTree(data, variant);
  const applied = applyOverrides(base, [
    ...valueOverrides(activeProps(data), instance.values),
    ...instance.overrides,
  ]);
  return { ...applied, variant };
}

/**
 * Why an instance's variant or values don't fit its component, or null:
 * what an agent placing one (PRD 78) is told to fix. A draft variant is
 * allowed, as the editor allows it; live pages show Default until it's
 * published.
 */
export function instanceIssue(
  data: Pick<ComponentData, "props" | "variants">,
  instance: Pick<ComponentInstance, "variant" | "values">,
): string | null {
  const id = instance.variant ?? null;
  if (id !== null && !data.variants.some((variant) => variant.id === id))
    return `It has no variant "${id}": use a variant's id, or null for Default`;
  for (const [key, value] of Object.entries(instance.values)) {
    const prop = data.props.find((each) => each.key === key);
    if (!prop) return `It has no prop "${key}"`;
    if (prop.kind === "toggle") {
      if (typeof value !== "boolean") return `"${key}" is true or false`;
    } else if (prop.kind === "option") {
      if (typeof value !== "string" || !prop.options?.includes(value))
        return `"${key}" is one of ${(prop.options ?? []).join(", ")}`;
    } else if (typeof value !== "string") return `"${key}" is text`;
  }
  return null;
}

/* States (PRD 78, part B) ------------------------------------------------- */

/**
 * How a component's Hover and Pressed play on a page: "whole", every
 * layer's at once while its instance is hovered or pressed anywhere, or
 * "layers", each layer's while that layer is. Kept in ROOT's custom
 * (`states`); a component without it plays them by layer, as before, and
 * so does one whose main is a site block (it has no styles to group by).
 */
export type ComponentStates = "whole" | "layers";
export const componentStates = (tree: Tree): ComponentStates =>
  tree.ROOT?.custom?.states === "whole" && canPlayWhole(tree)
    ? "whole"
    : "layers";

/** Whether the main is a layer with styles, so it can play as one. */
export function canPlayWhole(tree: Tree) {
  const main = mainLayerOf(tree);
  const node = main ? tree[main] : undefined;
  return !!node && isPrimitive(node);
}

/**
 * The state group an instance of the component is: a short name from its
 * id (FNV-1a, in base 36), the same on the server and in the editor.
 */
export function stateGroupOf(componentId: string) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < componentId.length; i++) {
    hash ^= componentId.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `c${(hash >>> 0).toString(36)}`;
}

const isPrimitive = (node: TreeNode) =>
  (primitiveNames as readonly string[]).includes(node.type.resolvedName);
const stylesOf = (node: TreeNode) =>
  (node.props.style ?? undefined) as Styles | undefined;
const hasStates = (styles: Styles | undefined) =>
  styleStates.some(
    (state) => Object.keys((styles?.[state] as object) ?? {}).length > 0,
  );

/**
 * A layer of an instance with its state group set (PRD 78, part B): with
 * "whole" states, the main is the group and each layer inside with a state
 * plays with it. Any group a layer kept from an earlier instance (layers
 * detached, then made a component) goes first, so it never names one
 * nothing on the page is.
 */
function withStateGroup(
  node: TreeNode,
  main: boolean,
  group: string | null,
): TreeNode {
  if (!isPrimitive(node)) return node;
  const { group: had, within: played, ...rest } = stylesOf(node) ?? {};
  const set: Pick<Styles, "group" | "within"> | null = !group
    ? null
    : main
      ? { group }
      : hasStates(rest)
        ? { within: group }
        : null;
  if (!set && had === undefined && played === undefined) return node;
  return { ...node, props: { ...node.props, style: { ...rest, ...set } } };
}

/**
 * The states a component made from these layers starts with: "whole",
 * unless a layer inside the main has states of its own (they keep playing
 * by layer, so the instance works as the layers did). A layer that played
 * with its old instance's group counts as the component's.
 */
export function initialStates(tree: Tree): ComponentStates {
  if (!canPlayWhole(tree)) return "layers";
  const main = mainLayerOf(tree);
  for (const [id, node] of Object.entries(tree)) {
    if (id === "ROOT" || id === main) continue;
    const styles = stylesOf(node);
    if (hasStates(styles) && !styles?.within) return "layers";
  }
  return "whole";
}

/* Swapping an instance's component (PRD 78, part B) ------------------------ */

export type Swapped = {
  instance: ComponentInstance;
  /** What didn't carry over: its variant, values and overrides. */
  lost: { variant: boolean; values: number; overrides: number };
};

/**
 * An instance moved to another component ("Swap component"): the variant
 * of the same name if the new one has it (else Default), the values of
 * props with the same key and kind that still fit, and the overrides of
 * layers the new main has as the same kind of block (one duplicated from
 * the other keeps them).
 */
export function swapInstance(
  instance: Pick<ComponentInstance, "variant" | "values" | "overrides">,
  from: Pick<ComponentData, "tree" | "props" | "variants">,
  to: { id: string } & ComponentData,
): Swapped {
  const variantId = instance.variant ?? null;
  const name = from.variants
    .find((variant) => variant.id === variantId)
    ?.name.trim()
    .toLowerCase();
  const variant =
    name === undefined
      ? null
      : (to.variants.find((each) => each.name.trim().toLowerCase() === name)
          ?.id ?? null);
  const values: Record<string, unknown> = {};
  let lostValues = 0;
  for (const [key, value] of Object.entries(instance.values)) {
    const was = from.props.find((prop) => prop.key === key);
    const prop = to.props.find((each) => each.key === key);
    if (
      prop &&
      (!was || was.kind === prop.kind) &&
      (value === null || valueFits(prop, value))
    )
      values[key] = value;
    else lostValues++;
  }
  const overrides = instance.overrides.filter((override) => {
    const was = from.tree[override.layer];
    const now = to.tree[override.layer];
    return (
      override.layer !== "ROOT" &&
      !!now &&
      (!was || was.type.resolvedName === now.type.resolvedName)
    );
  });
  return {
    instance: { component: to.id, variant, values, overrides },
    lost: {
      variant: variantId !== null && variant === null,
      values: lostValues,
      overrides: instance.overrides.length - overrides.length,
    },
  };
}

/** The id a component's layer gets inside an instance on a page. */
export const instanceLayerId = (instanceId: string, layerId: string) =>
  `${instanceId}--${layerId}`;

/**
 * An instance's layers as plain ones, ready to stand in its place: the main
 * takes the instance's id, parent and visibility, and the layers inside it
 * get ids made from the instance's (or from `idFor`, for fresh ones).
 */
export function instanceLayers(
  data: ComponentData,
  instanceId: string,
  instanceNode: Pick<TreeNode, "parent" | "hidden" | "props">,
  options: { drafts: boolean; idFor?: (layerId: string) => string },
): { root: string; nodes: Tree } | null {
  const parsed = componentInstanceSchema.safeParse(instanceNode.props);
  if (!parsed.success) return null;
  const { tree } = resolveInstance(data, parsed.data, options);
  const main = mainLayerOf(tree);
  if (!main || !tree[main]) return null;
  const group =
    componentStates(data.tree) === "whole"
      ? stateGroupOf(parsed.data.component)
      : null;
  const idFor =
    options.idFor ??
    ((layerId: string) => instanceLayerId(instanceId, layerId));
  const ids = new Map<string, string>([[main, instanceId]]);
  const mapped = (id: string) => {
    let next = ids.get(id);
    if (next === undefined) {
      next = idFor(id);
      ids.set(id, next);
    }
    return next;
  };
  const nodes: Tree = {};
  const stack = [main];
  while (stack.length > 0) {
    const id = stack.pop() as string;
    const node = tree[id];
    if (!node || Object.hasOwn(nodes, mapped(id))) continue;
    const linked = node.linkedNodes ?? {};
    nodes[mapped(id)] = {
      ...withStateGroup(node, id === main, group),
      nodes: node.nodes.map(mapped),
      linkedNodes: Object.fromEntries(
        Object.entries(linked).map(([slot, child]) => [slot, mapped(child)]),
      ),
      parent:
        id === main ? (instanceNode.parent ?? null) : mapped(node.parent ?? ""),
      ...(id === main && instanceNode.hidden ? { hidden: true } : {}),
    };
    stack.push(...node.nodes, ...Object.values(linked));
  }
  return { root: instanceId, nodes };
}

/** The ids of the components a page's tree uses. */
export function componentIdsIn(
  content: Record<string, { type: { resolvedName: string }; props: unknown }>,
): Set<string> {
  const ids = new Set<string>();
  for (const node of Object.values(content)) {
    if (node.type.resolvedName !== componentInstanceBlock) continue;
    const component = (node.props as { component?: unknown }).component;
    if (typeof component === "string") ids.add(component);
  }
  return ids;
}

/** How many instances of the component a page's tree holds. */
export function countInstances(
  content: Record<string, { type: { resolvedName: string }; props: unknown }>,
  componentId: string,
): number {
  let count = 0;
  for (const node of Object.values(content))
    if (
      node.type.resolvedName === componentInstanceBlock &&
      (node.props as { component?: unknown }).component === componentId
    )
      count++;
  return count;
}

/** How many of a page's instances of the component show each variant. */
export function instancesByVariant(
  content: Record<string, { type: { resolvedName: string }; props: unknown }>,
  componentId: string,
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const node of Object.values(content)) {
    if (node.type.resolvedName !== componentInstanceBlock) continue;
    const props = node.props as { component?: unknown; variant?: unknown };
    if (props.component !== componentId || typeof props.variant !== "string")
      continue;
    counts[props.variant] = (counts[props.variant] ?? 0) + 1;
  }
  return counts;
}

/**
 * The variants each component's instances in `trees` show, read in one
 * pass: on a page, or inside another component's tree.
 */
export function variantsShownIn(
  trees: Iterable<
    Record<string, { type: { resolvedName: string }; props: unknown }>
  >,
): Map<string, Set<string>> {
  const shown = new Map<string, Set<string>>();
  for (const tree of trees)
    for (const node of Object.values(tree)) {
      if (node.type.resolvedName !== componentInstanceBlock) continue;
      const { component, variant } = node.props as {
        component?: unknown;
        variant?: unknown;
      };
      if (typeof component !== "string" || typeof variant !== "string")
        continue;
      const variants = shown.get(component);
      if (variants) variants.add(variant);
      else shown.set(component, new Set([variant]));
    }
  return shown;
}

/**
 * A page's instances of the component in its order (layers, then slots,
 * from ROOT down), up to `limit`: each one's id and variant.
 */
export function instancesIn(
  content: Record<
    string,
    {
      type: { resolvedName: string };
      props: unknown;
      nodes: string[];
      linkedNodes?: Record<string, string>;
    }
  >,
  componentId: string,
  limit: number = componentUsageLimits.instances,
): { id: string; variant: string | null }[] {
  const found: { id: string; variant: string | null }[] = [];
  const seen = new Set<string>();
  const stack = ["ROOT"];
  while (stack.length > 0 && found.length < limit) {
    const id = stack.pop() as string;
    const node = content[id];
    if (!node || seen.has(id)) continue;
    seen.add(id);
    const props = node.props as { component?: unknown; variant?: unknown };
    if (
      node.type.resolvedName === componentInstanceBlock &&
      props.component === componentId
    )
      found.push({
        id,
        variant: typeof props.variant === "string" ? props.variant : null,
      });
    stack.push(
      ...[...node.nodes, ...Object.values(node.linkedNodes ?? {})].reverse(),
    );
  }
  return found;
}

/**
 * A page's tree with its instances turned into plain layers, as visitors
 * get it, the instances inside components too (part B2). An instance whose
 * component is gone (or not in `only`, when it's given) is left out, or
 * kept, as `only` says: `detach` expands just those components' instances
 * and keeps the rest. One inside its own component (a cycle the checks
 * never let through), nested deeper than `componentLimits.depth`, or past
 * `componentLimits.expanded` layers in all is left out.
 */
export function expandInstances(
  content: Tree,
  components: ReadonlyMap<string, ComponentData>,
  options: { drafts: boolean; only?: ReadonlySet<string> },
): Tree {
  const isInstance = (node: TreeNode) =>
    node.type.resolvedName === componentInstanceBlock;
  // Each instance with the components it's inside, outermost first.
  const queue: [string, readonly string[]][] = Object.entries(content)
    .filter(([, node]) => isInstance(node))
    .map(([id]) => [id, []]);
  if (queue.length === 0) return content;
  const out: Tree = { ...content };
  const removed = new Set<string>();
  let added = 0;
  for (const [id, within] of queue) {
    const node = out[id];
    if (!node) continue;
    const componentId = (node.props as { component?: unknown }).component;
    if (options.only && !options.only.has(componentId as string)) continue;
    const data =
      typeof componentId === "string" &&
      !within.includes(componentId) &&
      within.length < componentLimits.depth
        ? components.get(componentId)
        : undefined;
    const layers = data && instanceLayers(data, id, node, options);
    const size = layers ? Object.keys(layers.nodes).length : 0;
    delete out[id];
    if (!layers || added + size > componentLimits.expanded) {
      removed.add(id);
      continue;
    }
    added += size;
    const inside = [...within, componentId as string];
    for (const [layerId, layer] of Object.entries(layers.nodes))
      if (layerId === id || !Object.hasOwn(out, layerId)) {
        out[layerId] = layer;
        if (isInstance(layer)) queue.push([layerId, inside]);
      }
  }
  if (removed.size > 0)
    for (const [id, node] of Object.entries(out)) {
      const linked = Object.entries(node.linkedNodes ?? {});
      if (
        !node.nodes.some((child) => removed.has(child)) &&
        !linked.some(([, child]) => removed.has(child))
      )
        continue;
      out[id] = {
        ...node,
        nodes: node.nodes.filter((child) => !removed.has(child)),
        linkedNodes: Object.fromEntries(
          linked.filter(([, child]) => !removed.has(child)),
        ),
      };
    }
  return out;
}

/* Components inside components (part B2) ---------------------------------- */

/** What each component holds: the components its trees' instances are of. */
export type Nesting = ReadonlyMap<string, ReadonlySet<string>>;

/**
 * The nesting of components, from each one's trees (its draft's and its
 * published copy's, say: what either holds counts).
 */
export function nestingOf(
  components: Iterable<readonly [string, readonly (Tree | null | undefined)[]]>,
): Map<string, Set<string>> {
  const nesting = new Map<string, Set<string>>();
  for (const [id, trees] of components) {
    const held = new Set<string>();
    for (const tree of trees)
      if (tree) for (const each of componentIdsIn(tree)) held.add(each);
    nesting.set(id, held);
  }
  return nesting;
}

/** The components holding each one: `nesting` the other way round. */
function heldBy(nesting: Nesting): Map<string, string[]> {
  const by = new Map<string, string[]>();
  for (const [holder, held] of nesting)
    for (const each of held) {
      const holders = by.get(each);
      if (holders) holders.push(holder);
      else by.set(each, [holder]);
    }
  return by;
}

/** `ids` and every component inside them, through any chain. */
export function withNested(
  ids: Iterable<string>,
  holds: (id: string) => Iterable<string> | undefined,
): Set<string> {
  const found = new Set(ids);
  const stack = [...found];
  while (stack.length > 0)
    for (const held of holds(stack.pop() as string) ?? [])
      if (!found.has(held)) {
        found.add(held);
        stack.push(held);
      }
  return found;
}

/**
 * Why component `id` can't hold the components in `holds`, or null: one is
 * `id` itself or holds it, through any chain (it would draw inside itself
 * for ever), or the longest chain through it would nest deeper than
 * `componentLimits.depth`. `nesting` is what every component holds now;
 * `holds` stands in for `id`'s own.
 */
export function nestingIssue(
  id: string,
  holds: ReadonlySet<string>,
  nesting: Nesting,
  nameOf: (id: string) => string = () => "That component",
): string | null {
  if (holds.has(id)) return "A component can't hold itself";
  const next = new Map(nesting);
  next.set(id, holds);
  const by = heldBy(next);
  const above = withNested([id], (at) => by.get(at));
  for (const held of holds)
    if (above.has(held))
      return `${nameOf(held)} holds ${nameOf(id)}${
        nesting.get(held)?.has(id) ? "" : " inside another component"
      }, so ${nameOf(id)} can't hold it`;
  // The longest chains below and above it, each component's worked out
  // once (one met again on its own way counts no deeper).
  const longest = (next: (at: string) => Iterable<string>) => {
    const known = new Map<string, number>();
    const walk = (at: string): number => {
      const found = known.get(at);
      if (found !== undefined) return found;
      known.set(at, 1);
      let deepest = 0;
      for (const each of next(at)) deepest = Math.max(deepest, walk(each));
      known.set(at, deepest + 1);
      return deepest + 1;
    };
    return walk(id);
  };
  const chain =
    longest((at) => next.get(at) ?? []) + longest((at) => by.get(at) ?? []) - 1;
  return chain > componentLimits.depth
    ? `Components go ${componentLimits.depth} deep at most, one inside another, and this would make ${chain}`
    : null;
}

/* Editing a component ------------------------------------------------------ */

/**
 * Whether two trees differ in their layers rather than their settings: a
 * layer added, removed, moved or turned into another block. A variant can
 * only change settings.
 */
export function structureChanged(base: Tree, edited: Tree): boolean {
  const ids = Object.keys(base);
  if (ids.length !== Object.keys(edited).length) return true;
  return ids.some((id) => {
    const before = base[id] as TreeNode;
    const after = edited[id];
    return (
      !after ||
      after.type.resolvedName !== before.type.resolvedName ||
      !sameTree(after.nodes, before.nodes) ||
      !sameTree(after.linkedNodes ?? {}, before.linkedNodes ?? {})
    );
  });
}

/** Leaf by leaf, what turns `before` into `after`, as path and value pairs. */
function propChanges(
  before: unknown,
  after: unknown,
  path: string[],
  out: { prop: string; value: unknown }[],
) {
  if (sameTree(before, after)) return;
  // A style set where there was none (or null) saves key by key too, so
  // the main's later changes to its other keys still show.
  const from = before === undefined || before === null ? {} : before;
  if (isRecord(from) && isRecord(after) && path.length < 7) {
    for (const key of new Set([...Object.keys(from), ...Object.keys(after)]))
      propChanges(from[key], after[key], [...path, key], out);
    return;
  }
  const prop = path.join(".");
  if (!isOverridePath(prop)) return;
  out.push({ prop, value: after === undefined ? null : after });
}

/**
 * The overrides that turn the main's tree into `edited`, the same layers
 * with other settings: what a variant saves when it's edited on the canvas.
 */
export function diffOverrides(base: Tree, edited: Tree): ComponentOverride[] {
  const overrides: ComponentOverride[] = [];
  for (const [layer, node] of Object.entries(base)) {
    const after = edited[layer];
    if (!after || layer === "ROOT") continue;
    const changes: { prop: string; value: unknown }[] = [];
    propChanges(node.props, after.props, [], changes);
    for (const change of changes) overrides.push({ layer, ...change });
    if (Boolean(node.hidden) !== Boolean(after.hidden))
      overrides.push({ layer, prop: "hidden", value: Boolean(after.hidden) });
  }
  return overrides;
}

/** A component's draft with props and overrides whose layer is gone dropped. */
export function tidyComponent(data: ComponentData): {
  data: ComponentData;
  dropped: number;
} {
  const live = (layer: string) => layer !== "ROOT" && Boolean(data.tree[layer]);
  let dropped = 0;
  const props = data.props.filter((prop) => live(prop.layer));
  dropped += data.props.length - props.length;
  const variants = data.variants.map((variant) => {
    const overrides = variant.overrides.filter((override) =>
      live(override.layer),
    );
    dropped += variant.overrides.length - overrides.length;
    return overrides.length === variant.overrides.length
      ? variant
      : { ...variant, overrides };
  });
  return { data: { ...data, props, variants }, dropped };
}

/** A draft with the draft variants in `ids` made ready to go live. */
export function readyVariants(
  data: ComponentData,
  ids: readonly string[],
): ComponentData {
  if (
    !data.variants.some((variant) => variant.draft && ids.includes(variant.id))
  )
    return data;
  return {
    ...data,
    variants: data.variants.map((variant) =>
      variant.draft && ids.includes(variant.id)
        ? { ...variant, draft: false }
        : variant,
    ),
  };
}

/** The published copy of a draft: its draft variants left out. */
export function publishedCopy(data: ComponentData): ComponentData {
  return {
    ...data,
    variants: data.variants.filter((variant) => !variant.draft),
  };
}

/**
 * What `newer` drops of what an instance of `older` can name, in words
 * ("prop text", "variant highlighted", "layer text-2"): a prop's key, its
 * kind or one of its choices (an instance's values), a variant's id (its
 * variant) and a layer's id (its own overrides). Empty when every instance
 * of `older` still fits `newer` as it was set.
 */
export function componentDrops(
  older: ComponentData,
  newer: ComponentData,
): string[] {
  const drops: string[] = [];
  const props = new Map(newer.props.map((prop) => [prop.key, prop]));
  for (const prop of older.props) {
    const kept = props.get(prop.key);
    if (!kept) drops.push(`prop ${prop.key}`);
    else if (kept.kind !== prop.kind)
      drops.push(`prop ${prop.key}'s kind (${prop.kind}, now ${kept.kind})`);
    else
      for (const option of prop.options ?? [])
        if (!kept.options?.includes(option))
          drops.push(`prop ${prop.key}'s choice ${option}`);
  }
  const variants = new Set(newer.variants.map((variant) => variant.id));
  for (const variant of older.variants)
    if (!variants.has(variant.id)) drops.push(`variant ${variant.id}`);
  for (const id of Object.keys(older.tree))
    if (!(id in newer.tree)) drops.push(`layer ${id}`);
  return drops;
}

/** A setting of a layer the main can expose as a prop. */
export type ExposableSetting = {
  kind: ComponentPropKind;
  prop: string;
  label: string;
  options?: string[];
};

const colourLabels: Record<string, string> = {
  color: "Text colour",
  background: "Fill",
};
const textBlocks = new Set(["Text", "Heading"]);
const boxBlocks = new Set(["Section", "Stack", "Grid", "Item"]);

/** "cards.0.title" as "Cards 1 title", for a setting with no name of its own. */
function settingLabel(path: string[]) {
  const words = path
    .map((part) => (/^\d+$/.test(part) ? String(Number(part) + 1) : part))
    .join(" ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Setting keys (to translations) that are words to a component's props. */
const wordKeys = new Set([
  "name",
  "company",
  "date",
  "price",
  "amount",
  "value",
  "email",
  "phone",
]);
const isSettingKey = (key: string | undefined) =>
  key !== undefined && settingKeys.has(key) && !wordKeys.has(key);

/** The words, links and images in a section block's props, by path. */
function sectionSettings(
  value: unknown,
  path: string[],
  out: ExposableSetting[],
) {
  if (out.length >= 40 || path.length > 4) return;
  const key = path.at(-1);
  if (typeof value === "string") {
    const prop = path.join(".");
    if (!isOverridePath(prop)) return;
    if (key === "href")
      out.push({ kind: "link", prop, label: settingLabel(path) });
    else if (key === "src")
      out.push({ kind: "image", prop, label: settingLabel(path) });
    else if (value.length > 0 && !isSettingKey(key))
      out.push({ kind: "text", prop, label: settingLabel(path) });
    return;
  }
  if (isSettingKey(key) && key !== "href" && key !== "src") return;
  if (Array.isArray(value))
    for (const [index, item] of value.entries())
      sectionSettings(item, [...path, String(index)], out);
  else if (isRecord(value))
    for (const [child, item] of Object.entries(value))
      sectionSettings(item, [...path, child], out);
}

/**
 * What a layer of the main can expose as a prop: a text's words and colour,
 * a button's label, link and style, an image and its alt text, a box's fill
 * and link, a section's words, links and images, and any layer's visibility.
 */
export function layerSettings(node: TreeNode): ExposableSetting[] {
  const name = node.type.resolvedName;
  const settings: ExposableSetting[] = [];
  const colour = (key: keyof typeof colourLabels) =>
    settings.push({
      kind: "colour",
      prop: `style.desktop.${key}`,
      label: colourLabels[key] as string,
    });
  if (textBlocks.has(name)) {
    settings.push({ kind: "text", prop: "text", label: "Text" });
    colour("color");
  } else if (name === "Button") {
    settings.push(
      { kind: "text", prop: "label", label: "Label" },
      { kind: "link", prop: "href", label: "Link" },
      {
        kind: "option",
        prop: "variant",
        label: "Style",
        options: [...buttonVariants],
      },
    );
  } else if (name === "Image") {
    settings.push(
      { kind: "image", prop: "src", label: "Image" },
      { kind: "text", prop: "alt", label: "Alt text" },
    );
  } else if (boxBlocks.has(name)) {
    colour("background");
    settings.push(
      { kind: "link", prop: "href", label: "Link" },
      { kind: "image", prop: "image.src", label: "Cover image" },
    );
  } else if (name === "Icon") {
    colour("color");
  } else if (name !== componentInstanceBlock)
    // An instance inside offers only whether it shows: which component it
    // is, and its own settings, are the main's (part B2).
    sectionSettings(node.props, [], settings);
  settings.push({ kind: "toggle", prop: "hidden", label: "Visible" });
  return settings;
}

/**
 * A component's tree made from layers of a page: the layer (with what's in
 * it) under a fresh ROOT, keeping its ids so the page's instance can show
 * the same thing. Null when the layer isn't there. Its states play as a
 * whole unless a layer inside plays its own (`initialStates`); any state
 * group the layers kept from an instance they were detached from goes, as
 * the new instance sets its own.
 */
export function componentTreeFrom(content: Tree, layerId: string): Tree | null {
  const top = content[layerId];
  if (!top || layerId === "ROOT") return null;
  const root = content.ROOT;
  const tree: Tree = {
    ROOT: {
      type: { resolvedName: "Page" },
      isCanvas: true,
      props: {},
      displayName: root?.displayName ?? "Page",
      custom: {},
      hidden: false,
      nodes: [layerId],
      linkedNodes: {},
      parent: null,
    },
  };
  const stack = [layerId];
  while (stack.length > 0) {
    const id = stack.pop() as string;
    const node = content[id];
    if (!node || tree[id]) continue;
    tree[id] = id === layerId ? { ...node, parent: "ROOT" } : node;
    stack.push(...node.nodes, ...Object.values(node.linkedNodes ?? {}));
  }
  const whole = initialStates(tree) === "whole";
  for (const [id, node] of Object.entries(tree))
    if (id !== "ROOT") tree[id] = withStateGroup(node, false, null);
  if (whole)
    tree.ROOT = {
      ...(tree.ROOT as TreeNode),
      custom: { states: "whole" },
    };
  return tree;
}

/* Links the site refuses (PRD 97 part B) ---------------------------------- */

/** The settings `unsafeContentLink` reads links in. */
const linkSettings: ReadonlySet<string> = new Set([
  "markdown",
  "text",
  "format",
]);

/**
 * The first link the site refuses in what a component can show, or null:
 * its main with its props' defaults, then each variant, every layer read
 * as it reads its words. A component's tree is a page's, so its saves
 * refuse one as a page's do.
 */
export function unsafeComponentLink(data: ComponentData): string | null {
  for (const variant of [null, ...data.variants]) {
    const issue = unsafeContentLink(variantTree(data, variant));
    if (issue)
      return variant
        ? `In the ${variant.name} variant, ${issue.charAt(0).toLowerCase()}${issue.slice(1)}`
        : issue;
  }
  return null;
}

/**
 * The first link the site refuses that a page's instances show through
 * their own values and overrides, or null. Only the layers an instance
 * sets words or a format on are read, each as the component's layer reads
 * it, so a link of the component's own is its save's to refuse. `only`
 * limits it to those instances.
 */
export function unsafeInstanceLink(
  tree: Tree,
  components: ReadonlyMap<string, ComponentData>,
  only?: ReadonlySet<string>,
): string | null {
  for (const [id, node] of Object.entries(tree)) {
    if (node.type.resolvedName !== componentInstanceBlock) continue;
    if (only && !only.has(id)) continue;
    const parsed = componentInstanceSchema.safeParse(node.props);
    const data = parsed.success && components.get(parsed.data.component);
    if (!parsed.success || !data) continue;
    const layers = new Set(
      [
        ...valueOverrides(activeProps(data), parsed.data.values),
        ...parsed.data.overrides,
      ]
        .filter((each) => linkSettings.has(each.prop.split(".")[0] ?? ""))
        .map((each) => each.layer),
    );
    if (layers.size === 0) continue;
    const shown = resolveInstance(data, parsed.data, { drafts: true }).tree;
    const issue = unsafeContentLink(
      Object.fromEntries([...layers].map((layer) => [layer, shown[layer]])),
    );
    if (issue) return issue;
  }
  return null;
}

/* Translating instances (PRD 54) ------------------------------------------ */

/** A component as translating reads it: its draft, and its name for labels. */
export type NamedComponent = ComponentData & { name?: string };

/**
 * The words an instance shows, as text fields: a text prop's by
 * `<instance>:values.<key>`, any other words of the main by the layer
 * they're in, `<instance>--<layer>:<path>`. `setInstanceText` writes them
 * back into the page's copy as the instance's values and overrides, so a
 * translation keeps its own words and the main stays shared.
 */
function instanceTextFields(
  id: string,
  node: TreeNode,
  components: ReadonlyMap<string, NamedComponent>,
): TextField[] {
  const parsed = componentInstanceSchema.safeParse(node.props);
  if (!parsed.success) return [];
  const data = components.get(parsed.data.component);
  if (!data) return [];
  const { tree } = resolveInstance(data, parsed.data, { drafts: true });
  const main = mainLayerOf(tree);
  if (!main) return [];
  const props = activeProps(data);
  const name = data.name?.trim() || "Component";
  return textFields(tree, { ids: subtree(tree, main) }).map((field) => {
    const path = field.path.join(".");
    const prop = props.find(
      (each) =>
        each.layer === field.nodeId &&
        each.prop === path &&
        (each.kind === "text" || each.kind === "richtext"),
    );
    // A value is read as the layer it fills reads it (PRD 97 part B).
    if (prop)
      return {
        ...(field.format ? { format: field.format } : {}),
        key: `${id}:values.${prop.key}`,
        nodeId: id,
        path: ["values", prop.key],
        label: `${name} ${prop.label}`,
        text: field.text,
      };
    const layer = instanceLayerId(id, field.nodeId);
    return {
      ...field,
      key: `${layer}:${path}`,
      nodeId: layer,
      label: `${name} ${field.label}`,
    };
  });
}

/**
 * Every string of words on a page, in reading order, with the words its
 * instances show (their props' and the main's) as their own fields.
 */
export function pageTextFields(
  tree: Tree,
  components: ReadonlyMap<string, NamedComponent>,
): TextField[] {
  return subtree(tree, "ROOT").flatMap((id) => {
    const node = tree[id];
    if (node?.type.resolvedName !== componentInstanceBlock)
      return textFields(tree, { ids: [id] });
    return instanceTextFields(id, node, components);
  });
}

/**
 * Puts a translated instance field (from `pageTextFields`) into the page's
 * tree, in place: a prop's as the instance's value, the main's as one of
 * its overrides. Returns whether the key was an instance's.
 */
export function setInstanceText(tree: Tree, key: string, text: string) {
  const field = parseFieldKey(key);
  if (!field) return false;
  const own = tree[field.nodeId];
  const [first, prop, ...rest] = field.path;
  // A layer of the page's own is no instance's.
  if (own) {
    if (own.type.resolvedName !== componentInstanceBlock) return false;
    if (first !== "values" || !prop || rest.length > 0) return false;
    const props = own.props as ComponentInstance;
    own.props = { ...props, values: { ...props.values, [prop]: text } };
    return true;
  }
  const at = Object.keys(tree).find(
    (id) =>
      field.nodeId.startsWith(`${id}--`) &&
      tree[id]?.type.resolvedName === componentInstanceBlock,
  );
  const instance = at ? tree[at] : undefined;
  const path = field.path.join(".");
  if (!at || !instance || !isOverridePath(path)) return false;
  const layer = field.nodeId.slice(at.length + 2);
  const props = instance.props as ComponentInstance;
  const overrides = (props.overrides ?? []).filter(
    (each) => !(each.layer === layer && each.prop === path),
  );
  if (overrides.length >= componentLimits.overrides) return false;
  instance.props = {
    ...props,
    overrides: [...overrides, { layer, prop: path, value: text }],
  };
  return true;
}

/**
 * Puts a field from `pageTextFields` into the page's tree, in place: an
 * instance's words into the instance, the rest where they are. Returns
 * whether it did.
 */
export function setPageText(tree: Tree, key: string, text: string) {
  return (
    setInstanceText(tree, key, text) || setTextAt(tree as TextTree, key, text)
  );
}

/** The props of a new instance of a component: Default, nothing set. */
export const newInstanceProps = (componentId: string): ComponentInstance => ({
  component: componentId,
  variant: null,
  values: {},
  overrides: [],
});
