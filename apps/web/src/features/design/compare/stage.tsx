/*
 * Compare's stage (PRD 110): two sides drawn live, full window like the
 * page editor, each in its own iframe on the app's own origin. Side by
 * side, with a slider that wipes between them, or one over the other,
 * where Difference turns what's unchanged black. Both draw at the same
 * width and in the same state, and scroll together. Everything shown is in
 * the URL; `1` `2` `3`, `[` `]` and `D` work it from the keyboard.
 *
 * What's compared is the caller's: the admin's view (a page's sides, or a
 * component against main on a local checkout) and a share link's (part B)
 * each name their two sides, their frames and the row of pickers or names
 * under the top bar.
 *
 * Its frames stay mounted while the mode, the width and the state change,
 * so each keeps its place on the page; only another side reloads one.
 */
import {
  Button,
  cn,
  Input,
  Segmented,
  SegmentedItem,
  Spinner,
  Switch,
  Tooltip,
  TooltipProvider,
  TopBar,
} from "@repo/ui";
import {
  ArrowLeft,
  ChevronsLeftRight,
  Columns2,
  Layers,
  Moon,
  SquareSplitHorizontal,
  Sun,
} from "lucide-react";
import {
  type CSSProperties,
  memo,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Loading } from "../../../components/query-state";
import { frameLoads, lendsSession } from "../frames";
import type { FrameOverlay } from "../live-frame";
import {
  type FrameMessage,
  isWorkshopMessage,
  type ViewMessage,
} from "../workshop";
import {
  type CompareFrameMessage,
  type CompareMode,
  type CompareSearch,
  type CompareState,
  type CompareViewMessage,
  compareWidthRange,
  compareWidths,
  isCompareMessage,
} from "./search";
import {
  applyShortcut,
  type Box,
  type CompareView,
  clampWidth,
  scrollLink,
  shortcutFor,
  splitByKey,
  splitFromPointer,
  stageLayout,
  typingIn,
} from "./state";

/** Narrower than this, the view opens on the slider at a phone's width. */
const phoneQuery = "(max-width: 639px)";

const modes: { value: CompareMode; label: string; icon: typeof Columns2 }[] = [
  { value: "side", label: "Side by side", icon: Columns2 },
  { value: "slider", label: "Slider", icon: SquareSplitHorizontal },
  { value: "overlay", label: "Overlay", icon: Layers },
];

type FrameStatus = "loading" | "ready" | "error";

/**
 * How a frame talks to the view: compare's own frames (a page's side), or
 * the workshop's (a component), which say they've drawn by sending their
 * height and take the colour scheme as a theme.
 */
export type FrameProtocol = "compare" | "workshop";

/** One of the two sides the stage draws. */
export type StageSide = {
  /** A new key is a new frame: another side reloads, nothing else does. */
  key: string;
  src: string;
  label: string;
  protocol?: FrameProtocol;
};

/**
 * A value the URL keeps, changed here at once and written to the URL once
 * it stops changing: dragging the slider or the opacity writes one entry,
 * not one per pixel (Safari refuses more than 100 a 30 seconds).
 */
function useSettled(value: number, commit: (value: number) => Promise<void>) {
  const [draft, setDraft] = useState<number | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const commitRef = useRef(commit);
  commitRef.current = commit;
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const change = useCallback((next: number, now = false) => {
    setDraft(next);
    window.clearTimeout(timer.current);
    const flush = () =>
      void commitRef
        .current(next)
        .then(() => setDraft((shown) => (shown === next ? null : shown)));
    if (now) flush();
    else timer.current = window.setTimeout(flush, 250);
  }, []);
  return [draft ?? value, change] as const;
}

/**
 * A width preset or any width, typed. Experiments' variant compare uses it
 * too.
 */
export function WidthControls({
  width,
  onChange,
}: {
  width: number;
  onChange: (width: number) => void;
}) {
  const [draft, setDraft] = useState(String(width));
  useEffect(() => setDraft(String(width)), [width]);
  const commit = () => {
    const value = Number.parseInt(draft, 10);
    if (Number.isFinite(value)) onChange(clampWidth(value));
    else setDraft(String(width));
  };
  const preset = compareWidths.find((value) => value === width);
  return (
    <div className="flex min-w-0 items-center gap-1.25">
      <Segmented
        type="single"
        aria-label="Width"
        value={preset ? String(preset) : ""}
        onValueChange={(value) => value && onChange(Number(value))}
        className="w-auto"
      >
        {compareWidths.map((value) => (
          <SegmentedItem
            key={value}
            value={String(value)}
            className="px-2 tabular-nums"
          >
            {value}
          </SegmentedItem>
        ))}
      </Segmented>
      <Input
        type="number"
        inputMode="numeric"
        aria-label="Custom width in pixels"
        placeholder="Width"
        min={compareWidthRange.min}
        max={compareWidthRange.max}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit();
        }}
        className="w-17 tabular-nums"
      />
    </div>
  );
}

/**
 * One side's frame in its box on the stage. Its address is set once: a
 * frame that changes side is a new frame (keyed by its side), and the
 * state goes to it as a message so switching keeps its place.
 *
 * Both frames fill the view, so they always draw, but each waits for one
 * of Admin → Design's turns to load (`frames.ts`) and gives it back once
 * it's drawn, and reads the admin's session from this page.
 */
const SideFrame = memo(function SideFrame({
  index,
  src: initialSrc,
  protocol,
  state,
  title,
  box,
  width,
  height,
  scale,
  style,
  still,
  onFrame,
  onLoad,
  onReady,
  overlay,
}: {
  overlay?: FrameOverlay;
  index: 0 | 1;
  src: string;
  protocol: FrameProtocol;
  state: CompareState;
  title: string;
  box: Box;
  width: number;
  height: number;
  scale: number;
  style?: CSSProperties;
  /** While the slider is dragged, the frames leave the pointer to it. */
  still: boolean;
  onFrame: (index: 0 | 1, frame: HTMLIFrameElement | null) => void;
  onLoad: (index: 0 | 1, frame: HTMLIFrameElement) => void;
  onReady: (index: 0 | 1) => void;
}) {
  const [src] = useState(initialSrc);
  const frame = useRef<HTMLIFrameElement | null>(null);
  const [status, setStatus] = useState<FrameStatus>("loading");
  const [turn, setTurn] = useState(false);
  const giveBack = useRef<() => void>(() => {});
  useEffect(() => {
    const release = frameLoads(
      () => setTurn(true),
      () => true,
    );
    giveBack.current = release;
    return release;
  }, []);
  const ref = useCallback(
    (element: HTMLIFrameElement | null) => {
      frame.current = element;
      onFrame(index, element);
    },
    [index, onFrame],
  );

  // Only this frame's window, on this origin, is heard. A workshop frame
  // sends its height whenever it changes; only the first says it's drawn.
  const drawn = useRef(false);
  useEffect(() => {
    const ready = () => {
      giveBack.current();
      setStatus("ready");
      if (drawn.current) return;
      drawn.current = true;
      onReady(index);
    };
    const failed = () => {
      giveBack.current();
      setStatus("error");
    };
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (!frame.current || event.source !== frame.current.contentWindow)
        return;
      if (protocol === "workshop") {
        if (!isWorkshopMessage<FrameMessage>(event.data)) return;
        if (event.data.type === "size") ready();
        else if (event.data.type === "error") failed();
        return;
      }
      if (!isCompareMessage<CompareFrameMessage>(event.data)) return;
      if (event.data.type === "ready") ready();
      else if (event.data.type === "error") failed();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [index, onReady, protocol]);

  // The state, once the frame can hear it.
  useEffect(() => {
    if (status !== "ready") return;
    frame.current?.contentWindow?.postMessage(
      protocol === "workshop"
        ? ({
            source: "workshop",
            type: "view",
            theme: state,
          } satisfies ViewMessage)
        : ({
            source: "compare",
            type: "view",
            state,
          } satisfies CompareViewMessage),
      window.location.origin,
    );
  }, [state, status, protocol]);

  return (
    <div
      data-compare-box={index === 0 ? "before" : "after"}
      data-status={status}
      className="absolute overflow-hidden bg-white"
      style={{
        left: box.left,
        top: box.top,
        width: box.width,
        height: box.height,
        ...style,
      }}
    >
      {turn && (
        <iframe
          ref={ref}
          src={src}
          {...lendsSession}
          title={title}
          onLoad={(event) => onLoad(index, event.currentTarget)}
          className="block border-0 bg-white"
          style={{
            width,
            height,
            transform: scale === 1 ? undefined : `scale(${scale})`,
            transformOrigin: "top left",
            pointerEvents: still ? "none" : undefined,
          }}
        />
      )}
      {overlay?.(frame.current, status === "ready", scale)}
      {status === "loading" && (
        <div
          role="status"
          aria-label={`Loading ${title}`}
          className="absolute inset-0 grid place-items-center bg-panel"
        >
          <Spinner />
        </div>
      )}
    </div>
  );
});

/** The slider's handle: drag it, or use the arrow keys, Home and End. */
function SliderHandle({
  box,
  split,
  phone,
  beforeLabel,
  afterLabel,
  onStart,
  onDrag,
  onEnd,
  onLost,
  onKey,
}: {
  box: Box;
  split: number;
  phone: boolean;
  beforeLabel: string;
  afterLabel: string;
  onStart: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onDrag: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onEnd: (event: ReactPointerEvent<HTMLDivElement>) => void;
  /** The drag ended some other way: the capture was lost. */
  onLost: () => void;
  onKey: (split: number) => void;
}) {
  return (
    <div
      className="absolute top-0 z-10 w-6 -translate-x-1/2 cursor-ew-resize touch-none"
      style={{ left: box.left + (box.width * split) / 100, height: box.height }}
      onPointerDown={onStart}
      onPointerMove={onDrag}
      onPointerUp={onEnd}
      onPointerCancel={onEnd}
      onLostPointerCapture={onLost}
    >
      <div
        aria-hidden
        className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.2),0_0_8px_rgb(0_0_0/0.25)]"
      />
      <div
        role="slider"
        tabIndex={0}
        aria-label={`${beforeLabel} on the left, ${afterLabel} on the right`}
        aria-orientation="horizontal"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={split}
        aria-valuetext={`${Math.round(split)}% ${beforeLabel}`}
        onKeyDown={(event) => {
          const next = splitByKey(split, event.key, event.shiftKey);
          if (next === null) return;
          event.preventDefault();
          onKey(next);
        }}
        className={cn(
          "absolute left-1/2 grid size-11 -translate-x-1/2 place-items-center rounded-full bg-white text-[#111] shadow-[0_0_0_1px_rgb(0_0_0/0.12),0_4px_16px_rgb(0_0_0/0.25)] outline-none focus-visible:ring-2 focus-visible:ring-ring",
          phone ? "bottom-6" : "top-1/2 -translate-y-1/2",
        )}
      >
        <ChevronsLeftRight aria-hidden className="size-4" />
      </div>
    </div>
  );
}

/** Whether this window opens on a phone's layout, read once. */
export function usePhone() {
  const [phone] = useState(
    () =>
      typeof window !== "undefined" && window.matchMedia(phoneQuery).matches,
  );
  return phone;
}

export function CompareStage({
  view,
  update,
  phone,
  title,
  onBack,
  darkMode,
  actions,
  sides,
  before,
  after,
  pending = false,
  overlay,
  aside,
}: {
  /** Drawn over each side's frame. */
  overlay?: (index: 0 | 1) => FrameOverlay | undefined;
  /** Beside the stage: a panel of the caller's. */
  aside?: ReactNode;
  view: CompareView;
  /**
   * Changes the URL, worked out from the URL as it is now rather than as
   * last drawn, so a key pressed before the view catches up still counts
   * once.
   */
  update: (
    change: (view: CompareView) => Partial<CompareSearch>,
  ) => Promise<unknown>;
  phone: boolean;
  /** What's compared, after "Compare". */
  title?: string;
  onBack?: () => void;
  darkMode: boolean;
  /** More controls at the end of the top bar. */
  actions?: ReactNode;
  /** The row under the top bar: the sides' pickers. Left out, their names. */
  sides?: ReactNode;
  before: StageSide;
  after: StageSide;
  pending?: boolean;
}): ReactNode {
  const set = useCallback(
    (patch: Partial<CompareSearch>) => update(() => patch).then(() => {}),
    [update],
  );

  // The stage's size, as it changes.
  const stage = useRef<HTMLElement | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const measure = useCallback((element: HTMLElement | null) => {
    stage.current = element;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry)
        setSize({
          width: Math.floor(entry.contentRect.width),
          height: Math.floor(entry.contentRect.height),
        });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Two frames, scrolled together. Each load is a new window to listen to.
  const frames = useRef<[HTMLIFrameElement | null, HTMLIFrameElement | null]>([
    null,
    null,
  ]);
  const [link] = useState(scrollLink);
  const place = useCallback(
    (at: 0 | 1, y: number) => {
      const target = frames.current[at]?.contentWindow;
      if (target) link.place(at, target, y);
    },
    [link],
  );
  const onFrame = useCallback(
    (index: 0 | 1, frame: HTMLIFrameElement | null) => {
      frames.current[index] = frame;
    },
    [],
  );

  // The shortcuts, from the view or from a frame that has the keyboard.
  const onKey = useCallback(
    (event: KeyboardEvent) => {
      if (event.defaultPrevented || typingIn(event.target)) return;
      const shortcut = shortcutFor(event);
      if (!shortcut) return;
      event.preventDefault();
      void update((now) => applyShortcut(now, shortcut));
    },
    [update],
  );
  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onKey]);

  const onLoad = useCallback(
    (index: 0 | 1, frame: HTMLIFrameElement) => {
      const own = frame.contentWindow;
      if (!own) return;
      own.addEventListener(
        "scroll",
        () => {
          const y = link.moved(index, own.scrollY);
          if (y !== null) place(index === 0 ? 1 : 0, y);
        },
        { passive: true },
      );
      own.addEventListener("keydown", onKey);
    },
    [link, place, onKey],
  );
  // A side that draws later (one just picked) opens where the other is.
  const onReady = useCallback(
    (index: 0 | 1) => place(index, link.top),
    [link, place],
  );

  // The slider, dragged or keyed; written to the URL once it settles.
  const [split, moveSplit] = useSettled(view.split, (value) =>
    set({ split: value }),
  );
  const [opacity, moveOpacity] = useSettled(view.opacity, (value) =>
    set({ opacity: value }),
  );
  const [dragging, setDragging] = useState(false);
  // A key that leaves the slider mid-drag takes the handle, and its
  // pointerup, with it.
  if (dragging && view.mode !== "slider") setDragging(false);
  const layout = useMemo(
    () => stageLayout(view.mode, size, view.width),
    [view.mode, size, view.width],
  );
  const splitAt = (event: ReactPointerEvent) => {
    const left = stage.current?.getBoundingClientRect().left ?? 0;
    return splitFromPointer(
      event.clientX,
      left + layout.after.left,
      layout.after.width,
    );
  };

  const afterStyle: CSSProperties =
    view.mode === "slider"
      ? { clipPath: `inset(0 0 0 ${split}%)` }
      : view.mode === "overlay"
        ? view.diff
          ? { mixBlendMode: "difference" }
          : { opacity: opacity / 100 }
        : {};
  const frameProps = {
    state: view.state,
    width: view.width,
    height: layout.frameHeight,
    scale: layout.scale,
    still: dragging,
    onFrame,
    onLoad,
    onReady,
  };

  return (
    <TooltipProvider delayDuration={400}>
      <div className="flex h-dvh flex-col overflow-hidden bg-panel">
        <TopBar
          stack
          start={
            <>
              {onBack && (
                <Tooltip content="Back">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Back"
                    onClick={onBack}
                  >
                    <ArrowLeft />
                  </Button>
                </Tooltip>
              )}
              <h1 className="min-w-0 truncate font-[550] text-[12px] text-foreground">
                Compare
                {title && (
                  <span className="text-muted-foreground max-sm:hidden">
                    {" "}
                    · {title}
                  </span>
                )}
              </h1>
            </>
          }
          center={
            <Segmented
              type="single"
              aria-label="Mode"
              value={view.mode}
              onValueChange={(value) =>
                value && void set({ mode: value as CompareMode })
              }
              className="w-auto whitespace-nowrap"
            >
              {modes.map((mode, index) => (
                <SegmentedItem
                  key={mode.value}
                  value={mode.value}
                  aria-label={mode.label}
                  title={`${mode.label} (${index + 1})`}
                  className="px-2.5"
                >
                  <mode.icon aria-hidden />
                  <span className="max-md:hidden">{mode.label}</span>
                </SegmentedItem>
              ))}
            </Segmented>
          }
          end={
            <>
              {darkMode && (
                <Segmented
                  type="single"
                  aria-label="Colour scheme"
                  value={view.state}
                  onValueChange={(value) =>
                    value &&
                    void set({ state: value === "dark" ? "dark" : undefined })
                  }
                  className="w-auto"
                >
                  <SegmentedItem
                    value="light"
                    aria-label="Light"
                    className="px-2"
                  >
                    <Sun aria-hidden />
                  </SegmentedItem>
                  <SegmentedItem
                    value="dark"
                    aria-label="Dark"
                    className="px-2"
                  >
                    <Moon aria-hidden />
                  </SegmentedItem>
                </Segmented>
              )}
              <WidthControls
                width={view.width}
                onChange={(width) => void set({ width })}
              />
              {actions}
            </>
          }
        />
        <div className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 border-border border-b px-2.5 py-1.5">
          {sides ?? (
            <>
              <span className="truncate text-(--fr-text-muted)">
                Before <span className="text-foreground">{before.label}</span>
              </span>
              <span />
              <span className="truncate text-right text-(--fr-text-muted)">
                After <span className="text-foreground">{after.label}</span>
              </span>
            </>
          )}
        </div>
        {view.mode === "overlay" && (
          <div className="flex shrink-0 flex-wrap items-center justify-center gap-x-4 gap-y-1.5 border-border border-b px-2.5 py-1.5">
            <div className="flex items-center gap-2">
              <label
                htmlFor="compare-opacity"
                className={cn(
                  "text-muted-foreground",
                  view.diff && "opacity-50",
                )}
              >
                {after.label} over {before.label}
              </label>
              <input
                id="compare-opacity"
                type="range"
                min={0}
                max={100}
                step={1}
                value={opacity}
                disabled={view.diff}
                aria-valuetext={`${opacity}%`}
                onChange={(event) => moveOpacity(Number(event.target.value))}
                className="w-28 accent-tint disabled:opacity-50"
              />
              <span className="w-9 text-muted-foreground tabular-nums">
                {view.diff ? "100%" : `${opacity}%`}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Switch
                id="compare-difference"
                checked={view.diff}
                onCheckedChange={(on) => void set({ diff: on || undefined })}
              />
              <label htmlFor="compare-difference" title="D">
                Difference
              </label>
            </div>
          </div>
        )}
        <div className="flex min-h-0 flex-1">
          <main
            id="main-content"
            ref={measure}
            aria-label={`${before.label} and ${after.label}`}
            // Isolated, so Difference blends the two frames and nothing else.
            className="relative isolate min-h-0 min-w-0 flex-1 overflow-hidden bg-canvas"
          >
            {size.width > 0 && size.height > 0 && (
              <>
                <SideFrame
                  key={before.key}
                  index={0}
                  src={before.src}
                  protocol={before.protocol ?? "compare"}
                  title={`Before: ${before.label}`}
                  box={layout.before}
                  overlay={overlay?.(0)}
                  {...frameProps}
                />
                <SideFrame
                  key={after.key}
                  index={1}
                  src={after.src}
                  protocol={after.protocol ?? "compare"}
                  title={`After: ${after.label}`}
                  box={layout.after}
                  style={afterStyle}
                  overlay={overlay?.(1)}
                  {...frameProps}
                />
                {view.mode === "slider" && (
                  <SliderHandle
                    box={layout.after}
                    split={split}
                    phone={phone}
                    beforeLabel={before.label}
                    afterLabel={after.label}
                    onStart={(event) => {
                      if (event.button !== 0) return;
                      event.currentTarget.setPointerCapture(event.pointerId);
                      setDragging(true);
                      moveSplit(splitAt(event));
                    }}
                    onDrag={(event) => {
                      if (
                        event.currentTarget.hasPointerCapture(event.pointerId)
                      )
                        moveSplit(splitAt(event));
                    }}
                    onEnd={(event) => {
                      const held = event.currentTarget.hasPointerCapture(
                        event.pointerId,
                      );
                      setDragging(false);
                      if (held) moveSplit(splitAt(event), true);
                    }}
                    onLost={() => setDragging(false)}
                    onKey={(value) => moveSplit(value)}
                  />
                )}
              </>
            )}
            {pending && (
              <div className="absolute inset-x-0 top-0">
                <Loading />
              </div>
            )}
          </main>
          {aside}
        </div>
      </div>
    </TooltipProvider>
  );
}
