/*
 * The two previews in a page's history (PRD 81, part A): a version and what
 * it's compared with, each laid out at the chosen width and scaled to fit
 * its half, in one scroller so they scroll together. They render as the
 * editor's canvas does (no motion, nothing to click), with each block that
 * differs outlined in its change's colour. Loaded only when history opens,
 * so Admin → Pages doesn't carry the site's blocks.
 */
import { Editor, Frame, useNode } from "@craftjs/core";
import type { PageContent, VersionBlockChange } from "@repo/contracts";
import { cn, Skeleton } from "@repo/ui";
import {
  Component,
  type CSSProperties,
  createContext,
  type ReactElement,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { GlossaryTerms } from "../glossary/links";
import { EditorMedia } from "../media/editor-media";
import { SiteContext } from "../site/kit/editable";
import { prefersReducedMotion } from "../site/kit/motion";
import { upgradeContent } from "../site/primitives";
import { resolver } from "../site/resolver";

export type PreviewSide = {
  /** Remounts the preview when it changes: Craft reads content once. */
  key: string;
  label: ReactNode;
  content?: Record<string, unknown>;
};

const Marks = createContext<ReadonlyMap<string, VersionBlockChange>>(new Map());

/** Tags each block's element with its id and, when it differs, its change. */
function MarkNode({ render }: { render: ReactElement }) {
  const marks = useContext(Marks);
  const { id, dom } = useNode((node) => ({ dom: node.dom }));
  const change = marks.get(id);
  useEffect(() => {
    if (!dom) return;
    dom.dataset.versionNode = id;
    if (change) dom.dataset.versionChange = change;
    else delete dom.dataset.versionChange;
  }, [dom, id, change]);
  return render;
}

/**
 * A version with a block this build no longer has can't be drawn: it says
 * so in its pane rather than taking the history (and the page under it)
 * down. Its changes are still listed.
 */
class PaneBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <p className="p-6 text-center text-muted-foreground leading-[1.6]">
        This copy uses blocks the site no longer has, so it can't be shown here.
        Its changes are still listed.
      </p>
    ) : (
      this.props.children
    );
  }
}

function Pane({
  side,
  width,
  part,
  hidden,
}: {
  side: PreviewSide;
  width: number;
  part: boolean;
  /** Left out on narrow screens, where one preview shows at a time. */
  hidden: boolean;
}) {
  const column = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  // Craft reads it once per key; built once, not on every resize.
  const data = useMemo(
    () =>
      side.content &&
      JSON.stringify(upgradeContent(side.content as PageContent)),
    [side.content],
  );
  useLayoutEffect(() => {
    const element = column.current;
    if (!element) return;
    const measure = () =>
      setScale(Math.min(1, Math.max(0.1, element.clientWidth / width)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [width]);
  return (
    <div
      ref={column}
      className={cn("flex min-w-0 flex-1 flex-col", hidden && "max-md:hidden")}
    >
      <div className="sticky top-0 z-10 -mx-1 flex h-9 items-center gap-2 bg-canvas/90 px-1 backdrop-blur-sm">
        {side.label}
      </div>
      <div
        className="version-preview mx-auto overflow-hidden rounded-[3px] bg-white shadow-[0_0_0_1px_#0000000d,0_2px_8px_#00000014]"
        style={{ width: Math.round(width * scale) || undefined }}
      >
        {data && scale > 0 ? (
          <div
            inert
            className="pointer-events-none select-none"
            style={
              {
                width,
                zoom: scale,
                "--version-scale": scale,
              } as CSSProperties
            }
          >
            <PaneBoundary key={side.key}>
              <SiteContext.Provider value={{ nav: "light", part }}>
                <GlossaryTerms terms="all">
                  <Editor
                    resolver={resolver}
                    onRender={MarkNode}
                    // Laid out as the canvas: motion off, every block connected
                    // to its element, so changes can be marked.
                    enabled
                  >
                    <Frame data={data} />
                  </Editor>
                </GlossaryTerms>
              </SiteContext.Provider>
            </PaneBoundary>
          </div>
        ) : (
          <div className="grid gap-3 p-4" aria-hidden>
            <Skeleton className="h-40" />
            <Skeleton className="h-6 w-2/3" />
            <Skeleton className="h-24" />
          </div>
        )}
      </div>
    </div>
  );
}

export default function VersionPreviews({
  left,
  right,
  marks,
  width,
  part,
  shown,
  focus,
}: {
  left: PreviewSide;
  right: PreviewSide;
  marks: ReadonlyMap<string, VersionBlockChange>;
  width: number;
  /** The header, footer or not-found page. */
  part: boolean;
  /** The preview on narrow screens, where one shows at a time. */
  shown: "left" | "right";
  /** A block to scroll to and flash, from the list of changes. */
  focus: { id: string; at: number } | null;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = scroller.current;
    if (!focus || !root) return;
    const found = [
      ...root.querySelectorAll<HTMLElement>(
        `[data-version-node="${CSS.escape(focus.id)}"]`,
      ),
    ];
    found
      .find((element) => element.getClientRects().length > 0)
      ?.scrollIntoView({
        block: "center",
        behavior: prefersReducedMotion() ? "auto" : "smooth",
      });
    for (const element of found) element.dataset.versionFocus = "";
    const clear = () => {
      for (const element of found) delete element.dataset.versionFocus;
    };
    const done = setTimeout(clear, 1600);
    // Another block picked sooner: this one's ring goes now.
    return () => {
      clearTimeout(done);
      clear();
    };
  }, [focus]);
  return (
    <Marks.Provider value={marks}>
      <EditorMedia>
        <div
          ref={scroller}
          className="min-h-0 flex-1 overflow-auto overscroll-contain bg-canvas"
        >
          <div className="flex gap-6 px-4 pb-10 md:px-6">
            <Pane
              side={left}
              width={width}
              part={part}
              hidden={shown !== "left"}
            />
            <Pane
              side={right}
              width={width}
              part={part}
              hidden={shown !== "right"}
            />
          </div>
        </div>
      </EditorMedia>
    </Marks.Provider>
  );
}
