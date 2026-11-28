import type { PageComponentName, PageContent } from "../pages.js";

/** A block in a template page: its name, props and (for containers) children. */
export type BlockSpec = {
  block: PageComponentName;
  props?: Record<string, unknown>;
  children?: BlockSpec[];
};

/** How the shared header sits on a page: over a dark hero, or on white. */
export type NavMode = "transparent" | "light";

export type TemplatePage = {
  slug: string;
  title: string;
  description: string;
  nav?: NavMode;
  sections: BlockSpec[];
};

/** Turns a list of sections into the node tree Craft.js serializes. */
export function buildContent(
  sections: BlockSpec[],
  page: { nav?: NavMode; background?: string; color?: string } = {},
): PageContent {
  const nodes: PageContent = {};
  const counts = new Map<string, number>();
  const add = (spec: BlockSpec, parent: string): string => {
    const n = (counts.get(spec.block) ?? 0) + 1;
    counts.set(spec.block, n);
    const id = `${spec.block.toLowerCase()}-${n}`;
    const children = spec.children ?? [];
    const node: PageContent[string] = {
      type: { resolvedName: spec.block },
      isCanvas: spec.children !== undefined,
      props: spec.props ?? {},
      displayName: spec.block,
      custom: {},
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
      color: page.color ?? "#0b2427",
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
