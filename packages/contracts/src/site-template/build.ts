import type { PageComponentName, PageContent } from "../pages.js";
import type { PageAccessSetting } from "../paywalls.js";
import { presets } from "./presets/index.js";

/** A block in a template page: its name, props and (for containers) children. */
export type BlockSpec = {
  block: PageComponentName;
  /** The layer's name in the editor's Layers panel. */
  name?: string;
  props?: Record<string, unknown>;
  children?: BlockSpec[];
  /**
   * The preset's cards as instances of the template's sample component for
   * them (PRD 78, part A2), not plain layers: the about page's feature and
   * stat cards. Kept out of `props`, so a section added from the Insert tab
   * (which starts from the template's props) is plain layers.
   */
  instances?: true;
};

/** How a preset builds: `instances`, its cards as sample component instances. */
export type PresetOptions = { instances?: boolean };

/** Turns a section block's props into a tree of layout primitives (PRD 23). */
export type Preset = (
  props: Record<string, unknown>,
  options?: PresetOptions,
) => BlockSpec;

/** A section spec as primitives, when it has a preset; otherwise as it is. */
export function expand(spec: BlockSpec): BlockSpec {
  const preset = (presets as Partial<Record<string, Preset>>)[spec.block];
  return preset
    ? preset(spec.props ?? {}, { instances: spec.instances === true })
    : spec;
}

/** How the shared header sits on a page: over a dark hero, or on white. */
export type NavMode = "transparent" | "light";

export type TemplatePage = {
  slug: string;
  title: string;
  description: string;
  nav?: NavMode;
  sections: BlockSpec[];
  /**
   * A fixed id, for a page other rows point at (a showcase overlay a form
   * or a link names): the template owns it, so the site patch knows the
   * page wherever a person moved it.
   */
  id?: string;
  /** Its content as it is, for a page that isn't sections (an overlay). */
  content?: PageContent;
  /** Who can read it (PRD 94): a members' page. */
  access?: PageAccessSetting;
};

/** Turns a list of sections into the node tree Craft.js serializes. */
export function buildContent(
  sections: BlockSpec[],
  page: { nav?: NavMode; background?: string; color?: string } = {},
): PageContent {
  const nodes: PageContent = {};
  const counts = new Map<string, number>();
  const add = (source: BlockSpec, parent: string): string => {
    const spec = expand(source);
    const n = (counts.get(spec.block) ?? 0) + 1;
    counts.set(spec.block, n);
    const id = `${spec.block.toLowerCase()}-${n}`;
    const children = spec.children ?? [];
    const node: PageContent[string] = {
      type: { resolvedName: spec.block },
      isCanvas: spec.children !== undefined,
      // A copy: each page owns its props, so editing one page's never
      // changes the template's or another page's.
      props: structuredClone(spec.props ?? {}),
      displayName: spec.block,
      custom: spec.name ? { displayName: spec.name } : {},
      hidden: false,
      nodes: [],
      linkedNodes: {},
      parent,
    };
    nodes[id] = node;
    node.nodes = children.map((child) => add(child, id));
    return id;
  };
  const root: PageContent[string] = {
    type: { resolvedName: "Page" },
    isCanvas: true,
    props: {
      background: page.background ?? "#ffffff",
      color: page.color ?? "#111111",
      nav: page.nav ?? "light",
    },
    displayName: "Page",
    custom: {},
    hidden: false,
    nodes: [],
    linkedNodes: {},
    parent: null,
  };
  nodes.ROOT = root;
  root.nodes = sections.map((section) => add(section, "ROOT"));
  return nodes;
}
