/*
 * Live previews (PRD 107, part B): a page or an app screen drawn as it is
 * at a desktop's width, scaled down to fit and out of reach of the pointer
 * and keyboard.
 *
 * - A site page's draft (or one block of it) draws in this page itself
 *   (draft-preview.tsx): the top of the page, with the site's styles.
 * - An app screen is the route itself in an iframe on the app's own
 *   origin, as the signed-in admin sees it: each boots the app.
 * - A UI kit component's or site block's workshop state draws from its
 *   snapshot (snapshots.ts), or in a frame where one can't be taken.
 *
 * A preview draws once it's near the screen, waiting for a place and a
 * turn (frames.ts: every preview that can be seen draws, twenty in all,
 * four loading, none while a canvas moves), and lets go when it leaves.
 * One that can't be drawn says so, with the page's name and why, and tries
 * again when it's next brought to the screen.
 */
import type { SiteCourse, SiteEvents, SiteStore } from "@repo/contracts";
import { cn } from "@repo/ui";
import {
  lazy,
  type ReactNode,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  frameLoads,
  lendsSession,
  tooLong,
  tooLongMessage,
  useFramePlace,
  useOnScreen,
} from "./frames";
import { screenFrameName } from "./search";
import { SnapshotImage, useSnapshot } from "./snapshot";
import { captureScale } from "./snapshots";
import {
  draftFrameSrc,
  type FrameMessage,
  frameSrc,
  isWorkshopMessage,
} from "./workshop";

// The site's blocks load with the first page drawn, not with Design.
const DraftPreview = lazy(() => import("./draft-preview"));

export type PreviewState = "idle" | "waiting" | "loading" | "ready" | "failed";

/** The width previews draw at, and the height of what they show of it. */
export const previewViewport = { width: 1280, height: 800 } as const;
// An app screen says nothing when it's drawn: it counts as drawn a moment
// after it loads, once its first data is in.
const screenSettle = 800;

export function PreviewFrame({
  src,
  draft,
  title,
  width = previewViewport.width,
  height = previewViewport.height,
  scale,
  ready = "message",
  name,
  className,
}: {
  /** The frame's address, for what draws in a frame. */
  src: string;
  /**
   * A page's draft (or one block of it) to draw in this page instead, and
   * the event, product, category or course its fields are filled in with
   * (PRD 155, 156).
   */
  draft?: {
    page: string;
    node?: string;
    events?: SiteEvents;
    store?: SiteStore;
    course?: SiteCourse;
  };
  /** What it shows: the placeholder and any error name it. */
  title: string;
  /** The frame's size in CSS pixels, before scaling. */
  width?: number;
  height?: number;
  /** Left out, the preview fills the width it's given, at the frame's ratio. */
  scale?: number;
  /** "message": the frame says when it's drawn; "load": a route, drawn once loaded. */
  ready?: "message" | "load";
  name?: string;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const { near, seen } = useOnScreen(box, 200);
  const seenNow = useRef(seen);
  seenNow.current = seen;
  const [step, setStep] = useState<"waiting" | "loading" | "ready">("waiting");
  // Why it couldn't draw this address, until it's next brought to the screen.
  const [failed, setFailed] = useState<{ src: string; why: string } | null>(
    null,
  );
  const error = failed?.src === src ? failed.why : null;
  const settle = useRef<(() => void) | null>(null);
  const [draftHost, setDraftHost] = useState<HTMLDivElement | null>(null);
  const [fit, setFit] = useState(0);
  const shownScale = scale ?? fit;
  const sized = shownScale > 0;

  useLayoutEffect(() => {
    const element = box.current;
    if (scale !== undefined || !element) return;
    const observer = new ResizeObserver(([item]) =>
      setFit((item?.contentRect.width ?? 0) / width),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [scale, width]);

  useEffect(() => {
    if (!near) setFailed(null);
  }, [near]);

  const wanted = near && sized && error === null;
  const placed = useFramePlace(wanted, seen);

  const drawnHere = useRef<{
    drawn: () => void;
    fail: (why: string) => void;
  } | null>(null);
  // A new address loads again.
  useEffect(() => {
    if (!placed) return;
    setStep("waiting");
    let timer: ReturnType<typeof setTimeout> | undefined;
    let loading: (() => void) | null = null;
    const loaded = () => {
      clearTimeout(timer);
      loading?.();
      loading = null;
    };
    // A frame that failed is no longer wanted: it gives its place back.
    const fail = (why: string) => {
      loaded();
      setFailed({ src, why });
    };
    const drawn = () => {
      loaded();
      setStep((now) => (now === "loading" ? "ready" : now));
    };
    loading = frameLoads(
      () => {
        setStep("loading");
        timer = setTimeout(() => fail(tooLongMessage), tooLong);
      },
      () => seenNow.current,
    );
    settle.current = () => {
      clearTimeout(timer);
      timer = setTimeout(drawn, screenSettle);
    };
    drawnHere.current = { drawn, fail };
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (!frame.current || event.source !== frame.current.contentWindow)
        return;
      if (!isWorkshopMessage<FrameMessage>(event.data)) return;
      if (event.data.type === "size") drawn();
      else if (event.data.type === "error") fail(event.data.message);
    };
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      settle.current = null;
      drawnHere.current = null;
      loaded();
      setStep("waiting");
    };
  }, [placed, src]);

  const state: PreviewState =
    error !== null ? "failed" : !wanted ? "idle" : !placed ? "waiting" : step;
  const mounted = state === "loading" || state === "ready";
  return (
    <div
      ref={box}
      data-preview=""
      data-preview-state={state}
      // Nothing in it can be reached: it's a picture of the page.
      inert
      className={cn(
        "relative shrink-0 overflow-hidden bg-canvas",
        scale === undefined && "w-full",
        className,
      )}
      style={
        scale === undefined
          ? { aspectRatio: `${width} / ${height}` }
          : { width: width * scale, height: height * scale }
      }
    >
      {mounted && draft && (
        <div
          ref={setDraftHost}
          aria-hidden
          inert
          data-draft-preview=""
          className={cn(
            "pointer-events-none absolute top-0 left-0 origin-top-left select-none overflow-hidden bg-background",
            state !== "ready" && "opacity-0",
          )}
          style={{ width, height, transform: `scale(${shownScale})` }}
        >
          {/* Drawn into this element through a portal: a Page design
              card sits in an editor's form, and the page's own forms (Add
              to cart, Register) would be forms in a form, which React
              warns of for HTML that's parsed. Drawn by script they're
              forms of their own; inert, nothing in the picture can be
              focused, clicked or sent. */}
          {draftHost &&
            createPortal(
              <Suspense fallback={null}>
                <DraftPreview
                  page={draft.page}
                  node={draft.node}
                  events={draft.events}
                  store={draft.store}
                  course={draft.course}
                  height={height}
                  onDrawn={() => drawnHere.current?.drawn()}
                  onError={(why) => drawnHere.current?.fail(why)}
                />
              </Suspense>,
              draftHost,
            )}
        </div>
      )}
      {mounted && !draft && (
        <iframe
          ref={frame}
          src={src}
          name={name}
          {...lendsSession}
          title={title}
          tabIndex={-1}
          aria-hidden
          sandbox="allow-scripts allow-same-origin"
          onLoad={() => {
            if (ready === "load") settle.current?.();
          }}
          className={cn(
            "pointer-events-none absolute top-0 left-0 origin-top-left border-0 bg-background",
            state !== "ready" && "opacity-0",
          )}
          style={{ width, height, transform: `scale(${shownScale})` }}
        />
      )}
      {state !== "ready" && (
        <Placeholder state={state} title={title} error={error} />
      )}
    </div>
  );
}

/** What a preview shows until it's drawn: its name, or why it couldn't be. */
function Placeholder({
  state,
  title,
  error,
}: {
  state: PreviewState;
  title: string;
  error?: string | null;
}): ReactNode {
  return (
    <div
      className={cn(
        "absolute inset-0 grid place-content-center gap-1 p-2 text-center",
        state === "loading" && "animate-pulse",
      )}
    >
      {state === "failed" ? (
        <span
          role="alert"
          className="line-clamp-3 text-[11px] text-destructive"
        >
          {`Couldn't draw ${title}: ${error}`}
        </span>
      ) : (
        // The name is drawn, not written: the row or card around the
        // preview already says it.
        <span
          data-title={title}
          className="line-clamp-2 font-[550] text-(--fr-text-muted) text-[11px] before:content-[attr(data-title)]"
        />
      )}
    </div>
  );
}

/**
 * The top of a site page's draft, under the header: `width` wide on
 * screen, or as wide as it's given.
 */
export function PagePreview({
  pageId,
  title,
  width,
  events,
  store,
  course,
  className,
}: {
  pageId: string;
  title: string;
  width?: number;
  /** An event design's event (PRD 155); the sample event when left out. */
  events?: SiteEvents;
  /** A store design's product or category (PRD 156); a sample when left out. */
  store?: SiteStore;
  /** A course design's course (PRD 156, part C2); the sample when left out. */
  course?: SiteCourse;
  className?: string;
}) {
  return (
    <PreviewFrame
      src={draftFrameSrc(pageId)}
      draft={{ page: pageId, events, store, course }}
      title={title}
      scale={width === undefined ? undefined : width / previewViewport.width}
      className={className}
    />
  );
}

/** An app route, as the signed-in admin sees it. */
export function ScreenPreview({
  path,
  title,
  width,
  className,
}: {
  path: string;
  title: string;
  width?: number;
  className?: string;
}) {
  return (
    <PreviewFrame
      src={path}
      name={screenFrameName}
      ready="load"
      title={title}
      scale={width === undefined ? undefined : width / previewViewport.width}
      className={className}
    />
  );
}

/**
 * One block of a page's draft with the props the page gives it, at a
 * desktop's width: the top of it, `width` by `height` on screen.
 */
export function InstancePreview({
  pageId,
  node,
  title,
  width,
  height,
  className,
}: {
  pageId: string;
  node: string;
  title: string;
  width: number;
  height: number;
  className?: string;
}) {
  const scale = width / previewViewport.width;
  return (
    <PreviewFrame
      src={draftFrameSrc(pageId, node)}
      draft={{ page: pageId, node }}
      title={title}
      height={height / scale}
      scale={scale}
      className={className}
    />
  );
}

/**
 * A UI kit component's or site block's workshop state, at `frameWidth`:
 * its snapshot, or its frame where one can't be taken.
 */
export function WorkshopPreview({
  id,
  title,
  theme,
  frameWidth,
  width,
  height,
  className,
}: {
  id: string;
  title: string;
  theme: "light" | "dark";
  frameWidth: number;
  /** The preview's size on screen. */
  width: number;
  height: number;
  className?: string;
}) {
  const scale = width / frameWidth;
  const frameHeight = Math.round(height / scale);
  const box = useRef<HTMLDivElement>(null);
  const job = useMemo(
    () => ({
      id,
      state: "default",
      theme,
      width: frameWidth,
      height: frameHeight,
      crop: frameHeight,
      scale: captureScale(scale),
    }),
    [id, theme, frameWidth, frameHeight, scale],
  );
  const { snapshot, near } = useSnapshot(job, box, 200);
  const [shown, setShown] = useState<string | null>(null);
  if (snapshot === null)
    return (
      <PreviewFrame
        src={frameSrc({ id, state: "default", theme })}
        title={title}
        width={frameWidth}
        height={frameHeight}
        scale={scale}
        className={className}
      />
    );
  const state: PreviewState =
    snapshot && shown === snapshot.url ? "ready" : near ? "loading" : "idle";
  return (
    <div
      ref={box}
      data-preview=""
      data-preview-state={state}
      inert
      className={cn("relative shrink-0 overflow-hidden bg-canvas", className)}
      style={{ width, height }}
    >
      {snapshot && (
        <SnapshotImage
          snapshot={snapshot}
          title={title}
          width={frameWidth}
          scale={scale}
          onReady={() => setShown(snapshot.url)}
        />
      )}
      {state !== "ready" && <Placeholder state={state} title={title} />}
    </div>
  );
}
