/*
 * A reusable component (PRD 78) in the workshop's frame, for Explore (PRD
 * 109): its draft main, or one of its variants, drawn read-only as live
 * pages draw it, with the site's draft styles, on the page background
 * picked. What an agent saved is a variant's overrides on the main's
 * layers; drawn here, a variant has gone through the same checks
 * (applyOverrides) a page's instance does.
 */
import { type PageContent, variantTree } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef } from "react";
import { componentOptions } from "../../editor/components/queries";
import { ExperimentContext } from "../../experiments/split-test";
import { EditorMedia } from "../../media/editor-media";
import { SiteContext } from "../../site/kit/editable";
import { Content } from "../../site/page";
import { DraftSiteStyles } from "../../site-styles/draft";
import { siteStylesOptions } from "../../site-styles/queries";
import { DrawBoundary } from "../draft-frame";

const noTests = {};
// Drawn as a shared part is: as tall as the component, no screen height.
const site = { nav: "light" as const, part: true, preview: true };

export default function ComponentFrame({
  id,
  variant,
  background,
  onDrawn,
  onError,
}: {
  id: string;
  /** A variant's id; the main when left out. */
  variant?: string;
  background: string;
  onDrawn: () => void;
  onError: (message: string) => void;
}) {
  const component = useQuery(componentOptions(id));
  const styles = useQuery(siteStylesOptions);
  const data = component.data;
  const shown = variant
    ? data?.variants.find((each) => each.id === variant)
    : undefined;
  const missing = Boolean(data && variant && !shown);
  const tree = useMemo(() => {
    if (!data) return null;
    const drawn = variantTree(data, shown ?? null);
    const root = drawn.ROOT;
    // The page background picked, as a site block's frame takes it.
    return (
      root
        ? { ...drawn, ROOT: { ...root, props: { ...root.props, background } } }
        : drawn
    ) as PageContent;
  }, [data, shown, background]);
  const said = useRef({ onDrawn, onError });
  said.current = { onDrawn, onError };

  useEffect(() => {
    if (component.isError) said.current.onError(component.error.message);
    else if (missing) said.current.onError("This variant isn't there any more");
  }, [component.isError, component.error, missing]);

  // Drawn once the component and the site's styles are in and Craft has had
  // a frame to lay its tree out.
  const settled = Boolean(tree) && !styles.isPending && !missing;
  useEffect(() => {
    if (!settled) return;
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => said.current.onDrawn());
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [settled]);

  if (component.isError)
    return (
      <p role="alert" className="p-6 text-destructive">
        This component couldn't be drawn: {component.error.message}
      </p>
    );
  if (missing)
    return (
      <p role="alert" className="p-6 text-muted-foreground">
        This variant isn't there any more.
      </p>
    );
  if (!tree) return null;
  return (
    <DrawBoundary
      what="component"
      onError={(message) => said.current.onError(message)}
    >
      <DraftSiteStyles>
        <EditorMedia>
          <ExperimentContext.Provider value={noTests}>
            <SiteContext.Provider value={site}>
              <Content content={tree} />
            </SiteContext.Provider>
          </ExperimentContext.Provider>
        </EditorMedia>
      </DraftSiteStyles>
    </DrawBoundary>
  );
}
