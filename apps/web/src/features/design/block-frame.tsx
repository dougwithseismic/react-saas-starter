/*
 * A site block in the workshop's frame (PRD 108, part A): one block on a
 * page of its own, with the site's draft styles (PRD 77B) and the chosen
 * page background, drawn read-only as the public site draws it. Nothing it
 * does reaches the site: forms hold, links stay put, nothing is tracked.
 */
import { Editor, Frame } from "@craftjs/core";
import {
  appBlockLayer,
  appBlockName,
  appBlocks,
  importBlocks,
  type PageComponentName,
  type PageContent,
  type SiteStyles,
} from "@repo/contracts";
import { type ComponentType, Fragment, type ReactNode, useMemo } from "react";
import { ExperimentContext } from "../experiments/split-test";
import { SiteContext } from "../site/kit/editable";
import { MediaContext } from "../site/kit/media";
import type { BlockSchema } from "../site/kit/ui";
import { upgradeContent } from "../site/primitives";
import { resolver } from "../site/resolver";
import { templateProps } from "../site/template-props";
import { DraftSiteStyles } from "../site-styles/draft";
import { SiteStylesContext, SiteStylesSheet } from "../site-styles/sheet";
import { livePatch } from "./live-edits";
import { isBlockName, isCatalogueBlock, isSectionBlock } from "./workshop";

const noMedia = { entries: {} };
const noTests = {};
// Drawn as a shared part is: the page takes no screen height of its own, so
// the frame is as tall as the block.
const site = { nav: "light" as const, part: true, preview: true };

/** A block's props in a state. */
export function blockProps(
  name: string,
  state: string,
): Record<string, unknown> {
  if (isCatalogueBlock(name)) {
    const entry = importBlocks[name];
    if (state === "example") return structuredClone(entry.example);
    if (state === "empty") {
      const parsed = entry.props.safeParse({});
      return parsed.success ? (parsed.data as Record<string, unknown>) : {};
    }
  }
  if (state === "empty") return {};
  // The layer for blocks from code (PRD 105, part C2) draws the first one,
  // as Insert adds it.
  if (name === appBlockName) {
    const first = appBlocks[0];
    return first ? appBlockLayer(first) : {};
  }
  return isSectionBlock(name) ? templateProps(name) : {};
}

type Described = { schema?: BlockSchema; craft?: { props?: object } };

/**
 * The props a live edit may set on a block (PRD 108, part B): its
 * schema's fields, the ones its Style panel edits. A block without a
 * schema (the page, a layout primitive) takes the props it starts with.
 */
export function blockFields(
  name: PageComponentName,
  own: Record<string, unknown>,
): string[] {
  const block = (resolver as Record<string, Described | undefined>)[name];
  const fields = block?.schema?.fields;
  if (fields)
    return [
      ...new Set(
        fields.map((field) => field.key.split(".")[0] ?? "").filter(Boolean),
      ),
    ];
  return [
    ...new Set([
      ...Object.keys(block?.craft?.props ?? {}),
      ...Object.keys(own),
    ]),
  ];
}

/** The block alone on a page: the Page root and the block. */
export function blockContent(
  name: PageComponentName,
  props: Record<string, unknown>,
  background: string,
): PageContent {
  const page = { background, color: "#111111", nav: "light" };
  const node = (
    type: PageComponentName,
    nodeProps: Record<string, unknown>,
    parent: string | null,
    nodes: string[],
  ) => ({
    type: { resolvedName: type },
    isCanvas: type === "Page",
    props: nodeProps,
    displayName: type,
    custom: {},
    hidden: false,
    nodes,
    linkedNodes: {},
    parent,
  });
  if (name === "Page")
    return { ROOT: node("Page", { ...page, ...props, background }, null, []) };
  return {
    ROOT: node("Page", page, null, ["block"]),
    block: node(name, props, "ROOT", []),
  };
}

/**
 * The resolver with a code variant (PRD 109, part B) in the block's place:
 * the variant's component, with the block's editor settings, so a page
 * names it as it names the block.
 */
function resolverWith(name: PageComponentName, variant?: ComponentType) {
  if (!variant) return resolver;
  const block = (resolver as Record<string, Described | undefined>)[name];
  const drawn = (props: Record<string, unknown>) => {
    const Variant = variant as ComponentType<Record<string, unknown>>;
    return <Variant {...props} />;
  };
  Object.assign(drawn, { craft: block?.craft, schema: block?.schema });
  return { ...resolver, [name]: drawn };
}

function BlockState({
  name,
  state,
  background,
  patch,
  variant,
}: {
  name: PageComponentName;
  state: string;
  background: string;
  /** Props changed in the view (PRD 108, part B), over the state's. */
  patch?: Record<string, unknown>;
  /** A code variant drawn in the block's place. */
  variant?: ComponentType;
}) {
  const resolved = useMemo(() => resolverWith(name, variant), [name, variant]);
  const data = useMemo(() => {
    const own = blockProps(name, state);
    const content = upgradeContent(
      blockContent(name, own, background),
    ) as Record<string, { props?: Record<string, unknown> }>;
    const node = content[name === "Page" ? "ROOT" : "block"];
    // Only the block's own fields: the edit comes from a link.
    if (patch && node)
      node.props = {
        ...node.props,
        ...livePatch(patch, { data: blockFields(name, own) }),
      };
    return JSON.stringify(content);
  }, [name, state, background, patch]);
  return (
    <Editor resolver={resolved} enabled={false}>
      <Frame data={data} />
    </Editor>
  );
}

/** Each of `states` of the block, one under another. */
export default function BlockStates({
  name,
  states,
  background,
  cell,
  edits,
  styles,
  variant,
}: {
  name: string;
  states: readonly string[];
  background: string;
  /** Wraps each state: its label and error boundary. */
  cell: (state: string, drawn: ReactNode) => ReactNode;
  /** One state's props changed in the view (PRD 108, part B). */
  edits?: { state: string; patch: Record<string, unknown> };
  /** The site's styles with the view's token edits, in place of the draft. */
  styles?: SiteStyles;
  /** A code variant drawn in the block's place (PRD 109, part B). */
  variant?: ComponentType;
}) {
  if (!isBlockName(name)) return null;
  return (
    <LiveStyles styles={styles}>
      <MediaContext.Provider value={noMedia}>
        <ExperimentContext.Provider value={noTests}>
          <SiteContext.Provider value={site}>
            {states.map((state) => (
              <Fragment key={state}>
                {cell(
                  state,
                  // A new background draws the page again: Frame reads its
                  // data once.
                  <BlockState
                    key={`${background}:${edits?.state === state ? JSON.stringify(edits.patch) : ""}`}
                    name={name}
                    state={state}
                    background={background}
                    patch={edits?.state === state ? edits.patch : undefined}
                    variant={variant}
                  />,
                )}
              </Fragment>
            ))}
          </SiteContext.Provider>
        </ExperimentContext.Provider>
      </MediaContext.Provider>
    </LiveStyles>
  );
}

/** The view's styles while it sends them; the site's draft until then. */
function LiveStyles({
  styles,
  children,
}: {
  styles?: SiteStyles;
  children: ReactNode;
}) {
  if (!styles) return <DraftSiteStyles>{children}</DraftSiteStyles>;
  return (
    <SiteStylesContext.Provider value={styles}>
      <SiteStylesSheet styles={styles} />
      {children}
    </SiteStylesContext.Provider>
  );
}
