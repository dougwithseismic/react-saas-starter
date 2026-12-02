/*
 * A workshop frame as the view around it holds it (PRD 108, part A): an
 * iframe on the app's own origin at a CSS width, drawn scaled to fit, as
 * tall as what it draws. Each frame boots the app, so frames load once
 * they're near the screen and only two at a time; the theme and page
 * background reach a loaded frame by message, without loading it again.
 */
import { cn } from "@repo/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { useUiStore } from "../../stores/ui-store";
import {
  type FrameMessage,
  frameSrc,
  isWorkshopMessage,
  type LiveMessage,
  type ViewMessage,
} from "./workshop";

/* Turns: so many at a time, first come first served ------------------- */

function turns(limit: number) {
  const held = new Set<symbol>();
  const waiting: { key: symbol; start: () => void }[] = [];
  const next = () => {
    while (held.size < limit) {
      const turn = waiting.shift();
      if (!turn) return;
      held.add(turn.key);
      turn.start();
    }
  };
  /** Waits for a turn and calls `start`; the function returned gives it back. */
  return (start: () => void) => {
    const key = Symbol("turn");
    waiting.push({ key, start });
    next();
    return () => {
      const at = waiting.findIndex((turn) => turn.key === key);
      if (at >= 0) waiting.splice(at, 1);
      if (held.delete(key)) next();
    };
  };
}

/** Two frames load at a time. */
const loadTurn = turns(2);
/**
 * A dozen frames that let go off screen draw at once (cards, and a view's
 * frames per state): each runs the app.
 */
const drawTurn = turns(12);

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

export function LiveFrame({
  id,
  state,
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
}: {
  /** Props and tokens edited in the view (PRD 108, part B). */
  live?: Omit<LiveMessage, "source" | "type">;
  /** The design record's id. */
  id: string;
  /** One state; every state when left out. */
  state?: string;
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
  const [near, setNear] = useState(false);
  const [shown, setShown] = useState(false);
  const [ready, setReady] = useState(false);
  const [reported, setReported] = useState<number | null>(null);
  const look = useRef({ theme, bg });
  look.current = { theme, bg };
  const focus = useRef(onFocusState);
  focus.current = onFocusState;

  // The address holds the theme and background it starts with; changes
  // after that go by message.
  const src = useMemo(
    () => frameSrc({ id, state, ...look.current }),
    [id, state],
  );

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      ([entry]) => setNear(Boolean(entry?.isIntersecting)),
      { rootMargin: "300px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const wanted = near || (keepLoaded && shown);
  useEffect(() => {
    if (!wanted) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let loading: (() => void) | null = null;
    const loaded = () => {
      clearTimeout(timer);
      loading?.();
      loading = null;
    };
    const load = () => {
      loading = loadTurn(() => {
        setShown(true);
        // A frame that never says it's drawn gives its turn up anyway.
        timer = setTimeout(loaded, 10_000);
      });
    };
    let drawing: (() => void) | null = null;
    if (keepLoaded) load();
    else drawing = drawTurn(load);
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.source !== frame.current?.contentWindow) return;
      if (!isWorkshopMessage<FrameMessage>(event.data)) return;
      if (event.data.type === "size") {
        setReported(event.data.height);
        setReady(true);
        loaded();
      } else if (event.data.type === "focus") focus.current?.(event.data.state);
    };
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      loaded();
      drawing?.();
      if (!keepLoaded) {
        setShown(false);
        setReady(false);
      }
    };
  }, [wanted, keepLoaded]);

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
      {shown && wanted && (
        <iframe
          ref={frame}
          src={src}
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
    </div>
  );
}
