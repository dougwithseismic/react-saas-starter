/*
 * Live previews (PRD 107, part B): a page or an app screen drawn as it is,
 * in an iframe on the app's own origin at a desktop's width, scaled down to
 * fit and out of reach of the pointer and keyboard. A site page draws its
 * draft through the workshop's frame; an app screen is the route itself,
 * as the signed-in admin sees it.
 *
 * Each frame boots the app, so a preview loads once it's near the screen,
 * waits for a place and a turn (frames.ts: every preview that can be seen
 * draws, twenty in all, four loading), and lets its frame go when it
 * leaves. One that can't be drawn says so, with the page's name and why,
 * and tries again when it's next brought to the screen.
 */
import { cn } from "@repo/ui";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  frameLoads,
  lendsSession,
  tooLong,
  tooLongMessage,
  useFramePlace,
  useOnScreen,
} from "./frames";
import { screenFrameName } from "./search";
import {
  draftFrameSrc,
  type FrameMessage,
  frameSrc,
  isWorkshopMessage,
} from "./workshop";

export type PreviewState = "idle" | "waiting" | "loading" | "ready" | "failed";

/** The width previews draw at, and the height of what they show of it. */
export const previewViewport = { width: 1280, height: 800 } as const;
// An app screen says nothing when it's drawn: it counts as drawn a moment
// after it loads, once its first data is in.
const screenSettle = 800;

export function PreviewFrame({
  src,
  title,
  width = previewViewport.width,
  height = previewViewport.height,
  scale,
  ready = "message",
  name,
  className,
}: {
  src: string;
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
      {mounted && (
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
      )}
    </div>
  );
}

/**
 * A site page's draft, between the header's and footer's: `width` wide on
 * screen, or as wide as it's given.
 */
export function PagePreview({
  pageId,
  title,
  width,
  className,
}: {
  pageId: string;
  title: string;
  width?: number;
  className?: string;
}) {
  return (
    <PreviewFrame
      src={draftFrameSrc(pageId)}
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
      title={title}
      height={height / scale}
      scale={scale}
      className={className}
    />
  );
}

/** A UI kit component's or site block's workshop state, at `frameWidth`. */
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
  return (
    <PreviewFrame
      src={frameSrc({ id, state: "default", theme })}
      title={title}
      width={frameWidth}
      height={height / scale}
      scale={scale}
      className={className}
    />
  );
}
