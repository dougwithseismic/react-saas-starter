/*
 * Reusable components (PRD 78): the instance block a page holds and the
 * override shape it shares with variants. Kept apart from components.ts so
 * pages.ts can check an instance's props without importing the component
 * tree's own checks, which build on the page's.
 */
import { z } from "zod";

/** The block a page keeps an instance in: a reference, never a copy. */
export const componentInstanceBlock = "ComponentInstance";
export const componentBlockNames = [componentInstanceBlock] as const;

export const componentLimits = {
  /** Components a site can have. */
  components: 200,
  name: 60,
  props: 30,
  variants: 20,
  /** Overrides a variant, or an instance, can hold. */
  overrides: 300,
  key: 40,
  label: 60,
  options: 20,
  note: 200,
  /** Layers in one component's tree, its root included. */
  nodes: 500,
  /**
   * Components inside components (part B2), counted down the longest
   * chain: a component, one inside it, one inside that, and so on.
   */
  depth: 5,
  /** Layers a page's instances turn into, nested ones included. */
  expanded: 5000,
} as const;

const pathPart = /^[A-Za-z0-9_-]{1,60}$/;
const unsafeKeys = new Set(["__proto__", "prototype", "constructor"]);

/**
 * A prop path inside a layer's props, keys and list indexes joined by dots
 * ("text", "href", "style.desktop.color", "cards.2.title"), or "hidden" for
 * the layer's visibility. Never reaches an object's prototype.
 */
export function isOverridePath(path: string) {
  if (path.length === 0 || path.length > 200) return false;
  const parts = path.split(".");
  return (
    parts.length <= 8 &&
    parts.every((part) => pathPart.test(part) && !unsafeKeys.has(part))
  );
}

/**
 * One change to a layer of the main: its prop at `prop` becomes `value`
 * (null unsets it). `layer` is a layer id in the main's tree, so an override
 * survives edits to the main until that layer is removed.
 */
export const componentOverrideSchema = z.strictObject({
  layer: z.string().min(1).max(100),
  prop: z
    .string()
    .refine(isOverridePath, "An override names a prop by its path"),
  value: z
    .unknown()
    .refine((value): boolean => value !== undefined, "Give a value"),
});
export type ComponentOverride = { layer: string; prop: string; value: unknown };

/** The props of the instance block on a page. */
export const componentInstanceSchema = z.strictObject({
  component: z.string().min(1).max(100),
  /**
   * The variant it shows; null is the main's own tree, Default. Craft.js
   * drops null props when it saves a page, so a saved Default instance has
   * none: read it as `variant ?? null`.
   */
  variant: z.string().min(1).max(100).nullable().default(null),
  /** Values for the main's props, by ComponentProp.key. */
  values: z
    .record(z.string().min(1).max(componentLimits.key), z.unknown())
    .refine(
      (values) => Object.keys(values).length <= componentLimits.props,
      `An instance sets up to ${componentLimits.props} props`,
    ),
  overrides: z.array(componentOverrideSchema).max(componentLimits.overrides),
});
export type ComponentInstance = {
  component: string;
  /** Missing on a saved Default instance (see the schema). */
  variant?: string | null;
  values: Record<string, unknown>;
  overrides: ComponentOverride[];
};

/** Why a saved instance block isn't valid, or null. */
export function componentInstanceIssue(
  props: Record<string, unknown>,
  nodes: readonly string[],
): string | null {
  if (nodes.length > 0) return "A component instance holds no layers";
  return componentInstanceSchema.safeParse(props).success
    ? null
    : "A component instance isn't valid";
}
