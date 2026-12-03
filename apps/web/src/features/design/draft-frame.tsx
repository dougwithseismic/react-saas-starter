/*
 * A page's draft in the workshop's frame (PRD 107, part B): what Admin →
 * Design's previews and page map draw. The whole page sits between the
 * header's and footer's drafts, as a preview link shows it (PRD 81, part
 * B), with the site's draft styles. With a node, only that block, with the
 * props the page gives it (an instance). Read-only, as the public site
 * draws it: the frame holds forms and links, and nothing is tracked.
 */
import {
  type NavMode,
  type PageContent,
  sitePartSlugs,
  withoutSitePartBlocks,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { Component, type ReactNode, useEffect, useMemo, useRef } from "react";
import { ExperimentContext } from "../experiments/split-test";
import { SiteContext } from "../site/kit/editable";
import { MediaContext } from "../site/kit/media";
import { Content } from "../site/page";
import { DraftSiteStyles } from "../site-styles/draft";
import { siteStylesOptions } from "../site-styles/queries";
import { instanceContent } from "./instance";
import { designDraftOptions } from "./queries";

const noTests = {};

/**
 * A draft (or Explore's component, PRD 109) that throws says why, and the
 * view shows it on the card.
 */
export class DrawBoundary extends Component<
  {
    what: string;
    onError: (message: string) => void;
    children: ReactNode;
  },
  { error: string | null }
> {
  state = { error: null };
  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
  componentDidCatch(error: unknown) {
    this.props.onError(error instanceof Error ? error.message : String(error));
  }
  render() {
    return this.state.error !== null ? (
      <p role="alert" className="p-6 text-destructive">
        This {this.props.what} couldn't be drawn: {this.state.error}
      </p>
    ) : (
      this.props.children
    );
  }
}

export default function DraftFrame({
  page: pageId,
  node,
  onDrawn,
  onError,
}: {
  /** The page's id. */
  page: string;
  /** One block of it; the whole page when left out. */
  node?: string;
  /** Called once what's drawn has settled: the draft, its styles, its blocks. */
  onDrawn: () => void;
  onError: (message: string) => void;
}) {
  const draft = useQuery(designDraftOptions(pageId));
  const styles = useQuery(siteStylesOptions);
  const data = draft.data;
  const media = useMemo(() => ({ entries: data?.media ?? {} }), [data?.media]);
  const instance = useMemo(
    () => (data && node ? instanceContent(data.page.content, node) : null),
    [data, node],
  );
  const missing = Boolean(data && node && !instance);
  const said = useRef({ onDrawn, onError });
  said.current = { onDrawn, onError };

  useEffect(() => {
    if (draft.isError) said.current.onError(draft.error.message);
    else if (missing)
      said.current.onError("This block isn't on the page's draft any more");
  }, [draft.isError, draft.error, missing]);

  // Drawn once the draft and the site's styles are in and the blocks have
  // had a frame to lay out: Craft draws its tree after its first render.
  const settled = Boolean(data) && !styles.isPending && !missing;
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

  if (draft.isError)
    return (
      <p role="alert" className="p-6 text-destructive">
        This page couldn't be drawn: {draft.error.message}
      </p>
    );
  if (!data) return null;
  if (missing)
    return (
      <p role="alert" className="p-6 text-muted-foreground">
        This block isn't on the page's draft any more.
      </p>
    );
  const nav =
    (data.page.content.ROOT?.props.nav as NavMode | undefined) ?? "light";
  const part = sitePartSlugs.includes(data.page.slug);
  const drawn = (key: string, content: PageContent, asPart: boolean) => (
    <SiteContext.Provider value={{ nav, part: asPart, preview: true }}>
      <Content key={key} content={content} />
    </SiteContext.Provider>
  );
  return (
    <DrawBoundary
      what="page"
      onError={(message) => said.current.onError(message)}
    >
      <DraftSiteStyles>
        <MediaContext.Provider value={media}>
          {/* Split tests show their first variant; no one is assigned. */}
          <ExperimentContext.Provider value={noTests}>
            {instance ? (
              // A block on its own is as tall as it is, as a shared part.
              drawn(`node-${node}`, instance, true)
            ) : part ? (
              drawn("part", data.page.content, true)
            ) : (
              <>
                {data.header && drawn("header", data.header.content, true)}
                <div id="draft-page">
                  {drawn(
                    "page",
                    withoutSitePartBlocks(data.page.content),
                    false,
                  )}
                </div>
                {data.footer && drawn("footer", data.footer.content, true)}
              </>
            )}
          </ExperimentContext.Provider>
        </MediaContext.Provider>
      </DraftSiteStyles>
    </DrawBoundary>
  );
}
