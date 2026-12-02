/*
 * A compare frame (PRD 110, part A): one side of a page, drawn live in an
 * iframe on the app's own origin by the site's own renderer. The draft
 * between the header's and footer's drafts in the draft styles, or the
 * live page or a saved version between the published ones in the
 * published styles, as the server sends it.
 *
 * It fills its iframe and scrolls inside it, so the view can scroll two of
 * them together. It follows no links, sends no forms and records nothing
 * (the root route leaves it untracked). Admins and the demo account only:
 * the route is behind the admin gate, and the server checks again.
 */
import { type NavMode, withoutSitePartBlocks } from "@repo/contracts";
import { Button, EmptyState } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useSearch } from "@tanstack/react-router";
import { TriangleAlert } from "lucide-react";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import { Loading } from "../../../components/query-state";
import { ExperimentContext } from "../../experiments/split-test";
import { GlossaryTerms } from "../../glossary/links";
import { SiteContext } from "../../site/kit/editable";
import { MediaContext } from "../../site/kit/media";
import { Content } from "../../site/page";
import { SiteStylesContext, SiteStylesSheet } from "../../site-styles/sheet";
import { compareSideOptions } from "./queries";
import {
  type CompareFrameMessage,
  type CompareState,
  type CompareViewMessage,
  compareFramePath,
  isCompareMessage,
} from "./search";

const framed = typeof window !== "undefined" && window.parent !== window;
// Split tests show their first variant; no one is assigned.
const noTests = {};

// A signup or any other form sends nothing: its own submit handler never
// runs. The Form block runs its preview, which sends nothing either.
function holdSubmit(event: FormEvent) {
  if ((event.target as Element).closest("[data-preview-safe]")) return;
  event.preventDefault();
  event.stopPropagation();
}

function tell(type: CompareFrameMessage["type"]) {
  if (framed)
    window.parent.postMessage(
      { source: "compare", type } satisfies CompareFrameMessage,
      window.location.origin,
    );
}

// The return type is written out: inferring it reads the router's types,
// which include this page.
export default function CompareFramePage(): ReactNode {
  const search = useSearch({ from: compareFramePath });
  const side = useQuery({
    ...compareSideOptions(search.page, search.side),
    enabled: search.page !== "",
  });
  const data = side.data;
  const [state, setState] = useState<CompareState>(search.state);
  const media = useMemo(() => ({ entries: data?.media ?? {} }), [data?.media]);

  // The view sends the state as it changes, so switching it keeps the
  // frame where it's scrolled to.
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.source !== window.parent) return;
      if (!isCompareMessage<CompareViewMessage>(event.data)) return;
      if (event.data.type !== "view") return;
      if (event.data.state !== "light" && event.data.state !== "dark") return;
      setState(event.data.state);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  // The root route leaves the app's theme to the frame: the site draws in
  // its own colours either way, as visitors see it.
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = "light";
  }, []);

  // Links stay put.
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest("a[href]"))
        event.preventDefault();
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  // Drawn once the page has had two frames to lay out. A refetch that
  // fails (the window regains focus offline) keeps what's drawn.
  const failed = (side.isError && !data) || search.page === "";
  useEffect(() => {
    if (failed) {
      tell("error");
      return;
    }
    if (!data) return;
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => tell("ready"));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [data, failed]);

  if (failed)
    return (
      <main id="main-content" className="grid min-h-dvh place-items-center p-6">
        <EmptyState
          icon={<TriangleAlert />}
          title="This side couldn't be drawn"
          description={
            side.error?.message ?? "Pick a page to compare from Admin → Pages."
          }
          action={
            side.isError ? (
              <Button variant="secondary" onClick={() => void side.refetch()}>
                Try again
              </Button>
            ) : undefined
          }
        />
      </main>
    );
  if (!data) return <Loading page />;
  const nav =
    (data.page.content.ROOT?.props.nav as NavMode | undefined) ?? "light";
  return (
    <SiteStylesContext.Provider value={data.styles}>
      <SiteStylesSheet styles={data.styles} />
      <MediaContext.Provider value={media}>
        <ExperimentContext.Provider value={noTests}>
          {/* The terms the page mentions (PRD 96). */}
          <GlossaryTerms terms={data.terms}>
            {/* Light, or the site's dark mode where it has one (PRD 77). */}
            <div
              data-scheme={state}
              data-compare-side={data.kind}
              onSubmitCapture={holdSubmit}
            >
              {data.header && (
                <SiteContext.Provider
                  value={{ nav, part: true, preview: true }}
                >
                  <Content
                    key={`header-${data.header.publishedAt}`}
                    content={data.header.content}
                  />
                </SiteContext.Provider>
              )}
              <SiteContext.Provider value={{ nav, part: false, preview: true }}>
                <main id="main-content">
                  <Content
                    key={`${data.page.slug}-${data.page.publishedAt}`}
                    content={withoutSitePartBlocks(data.page.content)}
                  />
                </main>
              </SiteContext.Provider>
              {data.footer && (
                <SiteContext.Provider
                  value={{ nav, part: true, preview: true }}
                >
                  <Content
                    key={`footer-${data.footer.publishedAt}`}
                    content={data.footer.content}
                  />
                </SiteContext.Provider>
              )}
            </div>
          </GlossaryTerms>
        </ExperimentContext.Provider>
      </MediaContext.Provider>
    </SiteStylesContext.Provider>
  );
}
