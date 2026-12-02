/*
 * A site block in the workshop's frame (PRD 108, part A): one block on a
 * page of its own, with the site's draft styles (PRD 77B) and the chosen
 * page background, drawn read-only as the public site draws it. Nothing it
 * does reaches the site: forms hold, links stay put, nothing is tracked.
 */
import { Editor, Frame } from "@craftjs/core";
import {
  importBlocks,
  type PageComponentName,
  type PageContent,
} from "@repo/contracts";
import { Fragment, type ReactNode, useMemo } from "react";
import { ExperimentContext } from "../experiments/split-test";
import { SiteContext } from "../site/kit/editable";
import { MediaContext } from "../site/kit/media";
import { upgradeContent } from "../site/primitives";
import { resolver } from "../site/resolver";
import { templateProps } from "../site/template-props";
import { DraftSiteStyles } from "../site-styles/draft";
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
  return isSectionBlock(name) ? templateProps(name) : {};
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

function BlockState({
  name,
  state,
  background,
}: {
  name: PageComponentName;
  state: string;
  background: string;
}) {
  const data = useMemo(
    () =>
      JSON.stringify(
        upgradeContent(blockContent(name, blockProps(name, state), background)),
      ),
    [name, state, background],
  );
  return (
    <Editor resolver={resolver} enabled={false}>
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
}: {
  name: string;
  states: readonly string[];
  background: string;
  /** Wraps each state: its label and error boundary. */
  cell: (state: string, drawn: ReactNode) => ReactNode;
}) {
  if (!isBlockName(name)) return null;
  return (
    <DraftSiteStyles>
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
                    key={background}
                    name={name}
                    state={state}
                    background={background}
                  />,
                )}
              </Fragment>
            ))}
          </SiteContext.Provider>
        </ExperimentContext.Provider>
      </MediaContext.Provider>
    </DraftSiteStyles>
  );
}
