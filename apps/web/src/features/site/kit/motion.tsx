/*
 * The template's motion, measured from the reference
 * (docs/parity/pactum/recon/extract/motion-home.json): scroll reveals on a
 * one-second spring, lines that draw in, scroll-linked heading fills, quotes
 * that appear letter by letter, counters, tickers and a hero parallax. None of
 * it runs in the editor or in a still preview (StillMotion), and reduced
 * motion turns it off.
 */
import { useEditor } from "@craftjs/core";
import {
  type CSSProperties,
  createContext,
  type ElementType,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { mergeRefs } from "./refs";

export function useEditing() {
  return useEditor((state) => ({ enabled: state.options.enabled })).enabled;
}

let motionHeld = false;
/**
 * From now on everything draws as reduced motion does, whatever the
 * browser says: a review board's still frame (PRD 112), so its screenshots
 * show every reveal shown and every count finished.
 */
export function holdMotion() {
  motionHeld = true;
}

export const prefersReducedMotion = () =>
  motionHeld ||
  (typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches);

const Still = createContext(false);

/**
 * Draws the motion inside it at rest, in its final state: figures at their
 * value, headings filled, reveals shown, tickers and parallax held. For a
 * thumbnail or preview that shows a block rather than plays it. Once still,
 * everything inside stays still: `still={false}` below doesn't undo it.
 *
 * Reduced motion holds everything too, but only the browser knows about
 * it, so motion checks prefersReducedMotion() where it starts.
 */
export function StillMotion({
  still = true,
  children,
}: {
  still?: boolean;
  children?: ReactNode;
}) {
  const outer = useContext(Still);
  return <Still.Provider value={outer || still}>{children}</Still.Provider>;
}

/** Whether this is inside a still preview (StillMotion). */
export function useStill() {
  return useContext(Still);
}

// One observer for every element that reveals as it scrolls into view.
let observer: IntersectionObserver | null = null;
function revealObserver() {
  observer ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.setAttribute("data-shown", "");
        entry.target.dispatchEvent(new Event("site:shown"));
        observer?.unobserve(entry.target);
      }
    },
    { rootMargin: "0px 0px -8% 0px" },
  );
  return observer;
}

/** A ref that marks the element data-shown once it scrolls into view. */
export function useInViewRef<T extends Element>(active = true) {
  const current = useRef<T | null>(null);
  const [element, setElement] = useState<T | null>(null);
  useEffect(() => {
    if (!element || !active) return;
    const io = revealObserver();
    io.observe(element);
    return () => io.unobserve(element);
  }, [element, active]);
  return useCallback((next: T | null) => {
    if (current.current === next) return;
    current.current = next;
    setElement(next);
  }, []);
}

/**
 * Fades and lifts its content in when it scrolls into view (a spring of about
 * one second). Stagger siblings with delay, in seconds.
 */
export function Reveal({
  as: Tag = "div",
  kind = "slide",
  delay = 0,
  y = 30,
  x = 0,
  className,
  style,
  children,
}: {
  as?: ElementType;
  /** "slide": up 30px and in (750ms); "grow": from 0.75 (1s); "fade" (1s). */
  kind?: "slide" | "grow" | "fade";
  delay?: number;
  y?: number;
  x?: number;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}) {
  const enabled = useEditing();
  const still = useStill();
  const ref = useInViewRef<HTMLElement>(!enabled && !still);
  return (
    <Tag
      ref={ref}
      data-reveal={kind === "slide" ? "" : kind}
      className={className}
      style={
        {
          ...style,
          "--reveal-delay": `${delay}s`,
          ...(kind === "slide"
            ? { "--reveal-y": `${y}px`, "--reveal-x": `${x}px` }
            : {}),
        } as CSSProperties
      }
    >
      {children}
    </Tag>
  );
}

/** A 1px rule that draws in from the right as it scrolls into view. */
export function Line({
  className,
  color = "var(--line)",
  delay = 0,
  vertical = false,
}: {
  className?: string;
  color?: string;
  delay?: number;
  vertical?: boolean;
}) {
  const enabled = useEditing();
  const still = useStill();
  const ref = useInViewRef<HTMLDivElement>(!enabled && !still && !vertical);
  return (
    <div
      ref={ref}
      data-reveal={vertical ? undefined : "line"}
      aria-hidden="true"
      className={className}
      style={
        {
          [vertical ? "width" : "height"]: 1,
          alignSelf: "stretch",
          background: color,
          flex: "none",
          "--reveal-delay": `${delay}s`,
        } as CSSProperties
      }
    />
  );
}

/** Calls back on every animation frame while scrolling or resizing. */
function useScrollFrame(callback: () => void, active: boolean) {
  const saved = useRef(callback);
  saved.current = callback;
  useEffect(() => {
    if (!active) return;
    let frame = 0;
    const tick = () => {
      frame = 0;
      saved.current();
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(tick);
    };
    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [active]);
}

/** What a layer adds to an effect's element: its editor/motion ref and attributes. */
type LayerHooks = {
  rootRef?: (element: HTMLElement | null) => void;
  attributes?: Record<string, string | undefined>;
};
/**
 * A heading whose letters fill with colour as it scrolls up the window: none
 * while its top is below 75% of the window, all once it reaches 17%.
 */
export function FillText({
  text,
  as: Tag = "h2",
  className,
  style,
  from = "var(--fog)",
  to = "var(--ink)",
  rootRef,
  attributes,
}: LayerHooks & {
  text: string;
  as?: ElementType;
  className?: string;
  style?: CSSProperties;
  from?: string;
  to?: string;
}) {
  const ref = useRef<HTMLElement | null>(null);
  const filled = useRef(-1);
  const reduced = useStill() || prefersReducedMotion();
  useScrollFrame(() => {
    const element = ref.current;
    if (!element) return;
    const letters = element.querySelectorAll<HTMLElement>("[data-l]");
    const top = element.getBoundingClientRect().top;
    const height = window.innerHeight;
    const progress = Math.min(
      1,
      Math.max(0, (0.75 * height - top) / ((0.75 - 0.17) * height)),
    );
    const count = Math.round(progress * letters.length);
    if (count === filled.current) return;
    filled.current = count;
    letters.forEach((letter, index) => {
      letter.style.color = index < count ? to : "";
    });
  }, !reduced);
  if (reduced)
    return (
      <Tag
        ref={rootRef}
        className={className}
        style={{ ...style, color: to }}
        {...attributes}
      >
        {text}
      </Tag>
    );
  const words = text.split(/(\s+)/);
  return (
    <Tag
      ref={mergeRefs(ref, rootRef)}
      className={className}
      style={{ ...style, color: from }}
      {...attributes}
    >
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {words.map((word, w) =>
          /^\s+$/.test(word) ? (
            word
          ) : (
            // biome-ignore lint/suspicious/noArrayIndexKey: the text is static
            <span key={w} style={{ display: "inline-block" }}>
              {[...word].map((letter, l) => (
                <span
                  // biome-ignore lint/suspicious/noArrayIndexKey: the text is static
                  key={l}
                  data-l=""
                  style={{ transition: "color 0.2s linear" }}
                >
                  {letter}
                </span>
              ))}
            </span>
          ),
        )}
      </span>
    </Tag>
  );
}

/** Text whose letters fade and rise in one after another when it comes into view. */
export function CharReveal({
  text,
  as: Tag = "p",
  className,
  style,
  rootRef,
  attributes,
}: LayerHooks & {
  text: string;
  as?: ElementType;
  className?: string;
  style?: CSSProperties;
}) {
  const ref = useInViewRef<HTMLElement>(!useStill());
  let index = 0;
  return (
    <Tag
      ref={mergeRefs(ref, rootRef)}
      className={className}
      style={style}
      data-reveal-chars=""
      {...attributes}
    >
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {text.split(/(\s+)/).map((word, w) =>
          /^\s+$/.test(word) ? (
            word
          ) : (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: the text is static
              key={w}
              className="site-chars"
              style={{ display: "inline-block" }}
            >
              {[...word].map((letter, l) => (
                <span
                  // biome-ignore lint/suspicious/noArrayIndexKey: the text is static
                  key={l}
                  style={{ "--i": index++ } as CSSProperties}
                >
                  {letter}
                </span>
              ))}
            </span>
          ),
        )}
      </span>
    </Tag>
  );
}

/**
 * A figure like "98%" or "35+" that counts up from zero when it comes into
 * view (2.5s, easing out). Text without a number shows as it is.
 *
 * The server's HTML and the first paint hold the real figure, so crawlers,
 * link previews and readers without JavaScript never read "0". Only a figure
 * still below or above the window after hydration drops to zero, out of
 * sight, and counts up once it's seen; one already on screen stays put. In
 * a still preview it always shows the figure.
 */
export function CountUp({
  text,
  as: Tag = "span",
  className,
  style,
  duration = 2.5,
  rootRef,
  attributes,
}: LayerHooks & {
  text: string;
  as?: ElementType;
  className?: string;
  style?: CSSProperties;
  duration?: number;
}) {
  const match = /^(\D*)(\d[\d,]*(?:\.\d+)?)(.*)$/.exec(text);
  const ref = useRef<HTMLElement | null>(null);
  const target = match ? Number(match[2]?.replace(/,/g, "")) : 0;
  const [shown, setShown] = useState(match ? target : null);
  const decimals = match?.[2]?.split(".")[1]?.length ?? 0;
  const counts = match !== null;
  const still = useStill();
  useEffect(() => {
    const element = ref.current;
    if (!element || !counts) return;
    setShown(target);
    if (still || prefersReducedMotion()) return;
    const box = element.getBoundingClientRect();
    if (box.bottom > 0 && box.top < window.innerHeight) return;
    setShown(0);
    let frame = 0;
    const io = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      io.disconnect();
      const start = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / (duration * 1000));
        setShown(target * (1 - (1 - t) ** 3));
        if (t < 1) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    });
    io.observe(element);
    return () => {
      io.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [target, duration, counts, still]);
  if (!match || shown === null)
    return (
      <Tag ref={rootRef} className={className} style={style} {...attributes}>
        {text}
      </Tag>
    );
  const number = shown.toLocaleString("en-GB", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return (
    <Tag
      ref={mergeRefs(ref, rootRef)}
      className={className}
      style={style}
      aria-label={text}
      {...attributes}
    >
      {match[1]}
      {number}
      {match[3]}
    </Tag>
  );
}

/**
 * Content that scrolls past endlessly at a constant speed (87px a second, as
 * measured), horizontally or vertically.
 */
export function Ticker({
  children,
  speed = 87,
  vertical = false,
  className,
  style,
}: {
  children: ReactNode;
  speed?: number;
  vertical?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  const track = useRef<HTMLDivElement | null>(null);
  const [duration, setDuration] = useState(30);
  const still = useStill();
  useEffect(() => {
    const element = track.current;
    if (!element) return;
    const measure = () => {
      const size = vertical ? element.scrollHeight : element.scrollWidth;
      if (size > 0) setDuration(size / 2 / speed);
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(element);
    return () => resize.disconnect();
  }, [speed, vertical]);
  return (
    <div
      className={className}
      style={{ overflow: "hidden", ...style }}
      aria-hidden="true"
    >
      <div
        ref={track}
        className={vertical ? "site-ticker-y" : "site-ticker"}
        style={
          {
            "--ticker-duration": `${duration}s`,
            animationPlayState: still ? "paused" : undefined,
          } as CSSProperties
        }
      >
        <div
          style={{
            display: "flex",
            flexDirection: vertical ? "column" : "row",
            flex: "none",
          }}
        >
          {children}
        </div>
        <div
          style={{
            display: "flex",
            flexDirection: vertical ? "column" : "row",
            flex: "none",
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

/** Moves the element down at a fraction of the scroll, for a hero background. */
export function useParallax<T extends HTMLElement>(factor = 0.2) {
  const enabled = useEditing();
  const still = useStill();
  const ref = useRef<T | null>(null);
  useScrollFrame(
    () => {
      const element = ref.current;
      if (!element) return;
      const y = Math.min(window.scrollY, window.innerHeight * 1.5) * factor;
      element.style.transform = `translate3d(0, ${y}px, 0)`;
    },
    !enabled && !still && !prefersReducedMotion(),
  );
  return ref;
}
