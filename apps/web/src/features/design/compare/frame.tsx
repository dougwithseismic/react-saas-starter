/*
 * A compare frame (PRD 110): one side of a page, drawn live in an iframe on
 * the app's own origin by the site's own renderer, as the server sends it:
 *
 * - the draft, or an agent's suggested edit on it, between the header's and
 *   footer's drafts in the draft styles;
 * - the live page, a saved version or an experiment's variant between the
 *   published ones in the published styles. A section test's variant shows
 *   with its arm picked; every other split test shows its control.
 *
 * It fills its iframe and scrolls inside it, so the view can scroll two of
 * them together. It follows no links, sends no forms and records nothing
 * (the root route leaves it untracked).
 *
 * The admin's frame is behind the admin gate, and the server checks again.
 * A share link's frame (part B) is public: it asks for a slot of the link,
 * before or after, and the server reads which side that is from the link.
 * Members-only content comes sealed, as a preview link shows it.
 */
import {
  type ComparePageSideData,
  componentVariantSide,
  type NavMode,
  pagePath,
  shipLimits,
  withoutSitePartBlocks,
} from "@repo/contracts";
import { Button, EmptyState } from "@repo/ui";
import { type UseQueryResult, useQuery } from "@tanstack/react-query";
import { useSearch } from "@tanstack/react-router";
import { TriangleAlert } from "lucide-react";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Loading } from "../../../components/query-state";
import { ExperimentContext } from "../../experiments/split-test";
import { GlossaryTerms } from "../../glossary/links";
import { SiteContext } from "../../site/kit/editable";
import { MediaContext } from "../../site/kit/media";
import { holdMotion } from "../../site/kit/motion";
import { Content } from "../../site/page";
import { PagePaywallsContext } from "../../site/paywall/context";
import { SiteStylesContext, SiteStylesSheet } from "../../site-styles/sheet";
import { screenshot } from "../screenshot";
import {
  compareComponentSideOptions,
  compareShareSideOptions,
  compareSideOptions,
} from "./queries";
import {
  type CompareCapturedMessage,
  type CompareCaptureMessage,
  type CompareFrameMessage,
  type CompareState,
  type CompareViewMessage,
  compareFramePath,
  compareShareFramePagePath,
  isCompareMessage,
} from "./search";

const framed = typeof window !== "undefined" && window.parent !== window;
// Split tests show their first variant unless a side picks an arm.
const noTests = {};

/*
 * A review board's frame (PRD 112) draws the page settled, as reduced
 * motion shows it: every reveal shown, every heading filled, nothing half
 * way through an animation, so a screenshot shows all of it. Set before
 * anything draws; nothing else in the frame reads the address yet.
 */
if (
  framed &&
  new URLSearchParams(window.location.search).get("still") === "true"
) {
  holdMotion();
  const style = document.createElement("style");
  style.textContent =
    "*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition:none!important}";
  document.head.append(style);
}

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

/**
 * A screenshot of the side as drawn, for a review board (PRD 112), cut to
 * the board's height. One that fails is null.
 */
async function capture(element: HTMLElement | null, id: string) {
  const image = await screenshot(element, {
    quality: 0.85,
    maxHeight: shipLimits.shotHeight,
  });
  if (framed)
    window.parent.postMessage(
      {
        source: "compare",
        type: "captured",
        id,
        image,
      } satisfies CompareCapturedMessage,
      window.location.origin,
    );
}

/** One side, drawn from its query, in the state the view sends. */
function SideDrawing({
  side,
  initial,
  missing,
}: {
  side: UseQueryResult<ComparePageSideData>;
  initial: CompareState;
  /** Why nothing was asked for, when the address names no side. */
  missing?: string;
}): ReactNode {
  const data = side.data;
  const [state, setState] = useState<CompareState>(initial);
  const drawing = useRef<HTMLDivElement>(null);
  const media = useMemo(() => ({ entries: data?.media ?? {} }), [data?.media]);
  const arms = data?.arms ?? noTests;
  // A locked page's paywalls (PRD 94), each drawn in place.
  const paywalls = useMemo(
    () =>
      data?.paywalled
        ? {
            paywalls: data.paywalls ?? [],
            pageTitle: data.page.title,
            path: pagePath(data.page.slug),
            dialog: null,
            home: null,
          }
        : null,
    [data],
  );

  // The view sends the state as it changes, so switching it keeps the
  // frame where it's scrolled to. A review board asks for screenshots.
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.source !== window.parent) return;
      if (
        !isCompareMessage<CompareViewMessage | CompareCaptureMessage>(
          event.data,
        )
      )
        return;
      if (event.data.type === "capture") {
        if (typeof event.data.id === "string")
          void capture(drawing.current, event.data.id.slice(0, 40));
        return;
      }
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
  const failed = (side.isError && !data) || missing !== undefined;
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
          description={side.error?.message ?? missing}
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
        <PagePaywallsContext.Provider value={paywalls}>
          <ExperimentContext.Provider value={arms}>
            {/* The terms the page mentions (PRD 96). */}
            <GlossaryTerms terms={data.terms}>
              {/* Light, or the site's dark mode where it has one (PRD 77). */}
              <div
                ref={drawing}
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
                {/* A product test's side shows its product (PRD 110, C). */}
                <SiteContext.Provider
                  value={{ nav, part: false, preview: true, store: data.store }}
                >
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
        </PagePaywallsContext.Provider>
      </MediaContext.Provider>
    </SiteStylesContext.Provider>
  );
}

// The return types are written out: inferring them reads the router's
// types, which include these pages.

/**
 * The admin's frame: a page and one of its sides, or a reusable
 * component's Current or one of its variants (PRD 111).
 */
export default function CompareFramePage(): ReactNode {
  const search = useSearch({ from: compareFramePath });
  const component = search.component;
  const pageSide = useQuery({
    ...compareSideOptions(search.page, search.side),
    enabled: !component && search.page !== "",
  });
  const componentSide = useQuery({
    ...compareComponentSideOptions(
      component ?? "",
      search.live
        ? "live"
        : search.variant
          ? componentVariantSide(search.variant)
          : "main",
    ),
    enabled: Boolean(component),
  });
  return (
    <SideDrawing
      side={component ? componentSide : pageSide}
      initial={search.state}
      missing={
        !component && search.page === ""
          ? "Pick a page to compare from Admin → Pages."
          : undefined
      }
    />
  );
}

/** A share link's frame (part B): one slot of the link. */
export function SharedCompareFramePage({
  token,
}: {
  token: string;
}): ReactNode {
  const search = useSearch({ from: compareShareFramePagePath });
  const side = useQuery(compareShareSideOptions(token, search.slot));
  return <SideDrawing side={side} initial={search.state} />;
}
