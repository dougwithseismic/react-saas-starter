/*
 * A workshop frame as the view around it holds it (PRD 108, part A): an
 * iframe on the app's own origin at a CSS width, drawn scaled to fit, as
 * tall as what it draws. Each frame boots the app, so frames load once
 * they're near the screen, a few at a time (frames.ts), and one that hasn't
 * drawn in time, or says it can't draw, stops and says why; the theme and
 * page background reach a loaded frame by message, without loading it again.
 */
import { Button, cn } from "@repo/ui";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useUiStore } from "../../stores/ui-store";
import {
  frameLoads,
  lendsSession,
  tooLong,
  tooLongMessage,
  useFramePlace,
  useOnScreen,
} from "./frames";
import {
  type FrameMessage,
  frameSrc,
  isWorkshopMessage,
  type LiveMessage,
  type ViewMessage,
} from "./workshop";

/* The app's theme, as the frames should draw it ----------------------- */

const darkScheme = "(prefers-color-scheme: dark)";

export function useAppTheme(): "light" | "dark" {
  const chosen = useUiStore((state) => state.theme);
  const [systemDark, setSystemDark] = useState(
    () =>
      typeof window !== "undefined" && window.matchMedia(darkScheme).matches,
  );
  useEffect(() => {
    if (chosen !== "system") return;
    const media = window.matchMedia(darkScheme);
    const update = () => setSystemDark(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [chosen]);
  return chosen === "system" ? (systemDark ? "dark" : "light") : chosen;
}

/* The frame ------------------------------------------------------------ */

/** Drawn over a frame (notes, PRD 111), told where its iframe is. */
export type FrameOverlay = (
  frame: HTMLIFrameElement | null,
  ready: boolean,
  scale: number,
) => ReactNode;

export function LiveFrame({
  path,
  id,
  state,
  variant,
  width,
  scale,
  theme,
  bg,
  minHeight = 0,
  maxHeight = 4000,
  title,
  interactive = true,
  keepLoaded = true,
  onFocusState,
  className,
  live,
  overlay,
}: {
  /** Drawn over the frame (notes, PRD 111). */
  overlay?: FrameOverlay;
  /** Props and tokens edited in the view (PRD 108, part B). */
  live?: Omit<LiveMessage, "source" | "type">;
  /** The frame's route: the workshop's, or the UI kit's public one. */
  path?: string;
  /** The design record's id. */
  id: string;
  /** One state; every state when left out. */
  state?: string;
  /** A code variant file drawn in place of the component (PRD 109, part B). */
  variant?: string;
  /** The frame's width in CSS pixels, before scaling. */
  width: number;
  scale: number;
  theme: "light" | "dark";
  bg?: string;
  minHeight?: number;
  /** Taller than this, the frame scrolls inside. */
  maxHeight?: number;
  title: string;
  /** Pointer and keyboard reach the component; off for a card's thumbnail. */
  interactive?: boolean;
  /**
   * Keeps the frame once it's scrolled away. Off, it lets go off screen and
   * waits for one of a few turns to draw: a card's, and one of many in a view.
   */
  keepLoaded?: boolean;
  /** A state's name was clicked in a frame that draws every state. */
  onFocusState?: (state: string) => void;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const { near, seen } = useOnScreen(box, 300);
  const seenNow = useRef(seen);
  seenNow.current = seen;
  const [shown, setShown] = useState(false);
  const [ready, setReady] = useState(false);
  // Why it couldn't draw (it took too long, or the frame said why): it says
  // so until it's next brought to the screen.
  const [failed, setFailed] = useState<string | null>(null);
  const [reported, setReported] = useState<number | null>(null);
  const look = useRef({ theme, bg });
  look.current = { theme, bg };
  const focus = useRef(onFocusState);
  focus.current = onFocusState;

  // The address holds the theme and background it starts with; changes
  // after that go by message.
  const src = useMemo(
    () => frameSrc({ id, state, variant, ...look.current }, path),
    [id, state, variant, path],
  );

  useEffect(() => {
    if (!near) setFailed(null);
  }, [near]);

  const wanted = failed === null && (near || (keepLoaded && shown));
  // A frame that lets go off screen draws in one of the shared places; one
  // kept loaded only waits for a turn to load.
  const placed = useFramePlace(wanted && !keepLoaded, seen);
  const go = keepLoaded ? wanted : placed;
  useEffect(() => {
    if (!go) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let loading: (() => void) | null = null;
    const loaded = () => {
      clearTimeout(timer);
      loading?.();
      loading = null;
    };
    // It stops, so the turn it gives back isn't a fifth frame loading.
    const stop = (why: string) => {
      loaded();
      setShown(false);
      setReady(false);
      setFailed(why);
    };
    loading = frameLoads(
      () => {
        setShown(true);
        timer = setTimeout(() => stop(tooLongMessage), tooLong);
      },
      () => seenNow.current,
    );
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.source !== frame.current?.contentWindow) return;
      if (!isWorkshopMessage<FrameMessage>(event.data)) return;
      if (event.data.type === "size") {
        setReported(event.data.height);
        setReady(true);
        loaded();
      } else if (event.data.type === "focus") focus.current?.(event.data.state);
      else if (event.data.type === "error")
        stop(String(event.data.message).slice(0, 200));
    };
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      loaded();
      if (!keepLoaded) {
        setShown(false);
        setReady(false);
      }
    };
  }, [go, keepLoaded]);

  // The theme and background, once the frame listens and whenever they change.
  useEffect(() => {
    if (ready)
      frame.current?.contentWindow?.postMessage(
        { source: "workshop", type: "view", theme, bg } satisfies ViewMessage,
        window.location.origin,
      );
  }, [ready, theme, bg]);

  // Props and tokens edited, the same way (PRD 108, part B).
  const edits = useMemo(() => (live ? JSON.stringify(live) : null), [live]);
  useEffect(() => {
    if (ready && edits)
      frame.current?.contentWindow?.postMessage(
        {
          source: "workshop",
          type: "live",
          ...JSON.parse(edits),
        } satisfies LiveMessage,
        window.location.origin,
      );
  }, [ready, edits]);

  const height = Math.min(maxHeight, Math.max(minHeight, reported ?? 160));
  return (
    <div
      ref={box}
      className={cn("relative overflow-hidden", className)}
      style={{ width: width * scale, height: height * scale }}
    >
      {failed !== null && (
        <div className="absolute inset-0 grid place-content-center justify-items-center gap-2 p-2 text-center">
          <span role="alert" className="text-[11px] text-destructive">
            {`Couldn't draw ${title}: ${failed}`}
          </span>
          {interactive && (
            <Button
              variant="secondary"
              className="h-7 px-2"
              onClick={() => setFailed(null)}
            >
              Try again
            </Button>
          )}
        </div>
      )}
      {shown && wanted && (
        <iframe
          ref={frame}
          src={src}
          {...lendsSession}
          title={title}
          tabIndex={interactive ? undefined : -1}
          aria-hidden={interactive ? undefined : true}
          data-ready={ready || undefined}
          className={cn(
            "absolute top-0 left-0 origin-top-left border-0 bg-background",
            !interactive && "pointer-events-none",
            !ready && "opacity-0",
          )}
          style={{ width, height, transform: `scale(${scale})` }}
        />
      )}
      {overlay?.(frame.current, ready && shown && wanted, scale)}
    </div>
  );
}
