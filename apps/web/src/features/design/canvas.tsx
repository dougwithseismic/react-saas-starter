/*
 * Admin → Design's canvas (PRD 107): one surface that pans and zooms, with
 * the page editor's zoom steps and shortcuts (PRD 77, part A). ⌘+ and ⌘-
 * step, ⌘0 fits, ⌘1 goes to 100%, ⌘ or Ctrl with the wheel (or a pinch)
 * zooms around the pointer, the wheel pans, and Space-drag, the middle
 * button or a drag on the empty canvas pans. On a phone one finger pans and
 * two pinch. The canvas never makes the page wider: it clips what it draws.
 */
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
  FloatingToolbar,
  Tooltip,
  TooltipProvider,
} from "@repo/ui";
import { ChevronDown, Minus, Plus } from "lucide-react";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { clampZoom, stepZoom, wheelZoom } from "../editor/layer-ops";
import {
  type ShortcutId,
  shortcutFor,
  shortcutText,
  zoomShortcuts,
} from "../editor/shortcuts";
import { LiveCards } from "./card";

type View = { x: number; y: number; zoom: number };
type Point = { x: number; y: number };
type Gesture =
  | { kind: "pending"; id: number; start: Point; view: View }
  | { kind: "pan"; id: number; start: Point; view: View }
  | { kind: "pinch"; distance: number; mid: Point; view: View };

const pad = 24;
/** From this zoom up, cards draw their components live (PRD 108). */
const liveZoom = 75;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const middle = (a: Point, b: Point) => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
});
const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

export function DesignCanvas({
  label,
  resetKey,
  start = "read",
  onFind,
  children,
}: {
  label: string;
  /** A new value puts the view back to its start: a new view, filter or page. */
  resetKey: string;
  /**
   * "read" keeps a wide canvas at full size on a phone, to pan around;
   * "width" fits a narrow one to the screen.
   */
  start?: "read" | "width";
  /** ⌘K: the view's search or picker. */
  onFind?: () => void;
  children: ReactNode;
}) {
  const viewport = useRef<HTMLElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ x: pad, y: pad, zoom: 100 });
  const [pan, setPan] = useState<"ready" | "drag" | null>(null);
  const current = useRef(view);
  current.current = view;
  const find = useRef(onFind);
  find.current = onFind;
  const space = useRef(false);

  const size = useCallback(() => {
    const box = viewport.current;
    const content = world.current;
    return {
      width: box?.clientWidth ?? 0,
      height: box?.clientHeight ?? 0,
      contentWidth: content?.offsetWidth ?? 0,
      contentHeight: content?.offsetHeight ?? 0,
    };
  }, []);

  /** Zooms to `percent`, keeping the canvas point under `at` where it is. */
  const zoomAt = useCallback(
    (percent: number, at?: Point) => {
      const { width, height } = size();
      const point = at ?? { x: width / 2, y: height / 2 };
      setView((prev) => {
        const zoom = clampZoom(percent);
        const ratio = zoom / prev.zoom;
        return {
          zoom,
          x: point.x - (point.x - prev.x) * ratio,
          y: point.y - (point.y - prev.y) * ratio,
        };
      });
    },
    [size],
  );

  /** The whole canvas in view, centred. */
  const fitAll = useCallback(() => {
    const { width, height, contentWidth, contentHeight } = size();
    if (!contentWidth || !contentHeight) return;
    const zoom = clampZoom(
      Math.min(
        ((width - pad * 2) / contentWidth) * 100,
        ((height - pad * 2) / contentHeight) * 100,
      ),
    );
    setView({
      zoom,
      x: (width - (contentWidth * zoom) / 100) / 2,
      y: Math.max(pad, (height - (contentHeight * zoom) / 100) / 2),
    });
  }, [size]);

  const zoomTo = useCallback(
    (step: ShortcutId | number) => {
      if (typeof step === "number") zoomAt(step);
      else if (step === "zoomFit") fitAll();
      else if (step === "zoom100") zoomAt(100);
      else if (step === "zoomIn" || step === "zoomOut")
        zoomAt(stepZoom(current.current.zoom, step === "zoomIn" ? 1 : -1));
    },
    [fitAll, zoomAt],
  );

  // The start, from the top: as wide as fits, at no more than 100% and no
  // less than half size, or (for a wide canvas on a phone) at full size so
  // its cards can be read.
  // biome-ignore lint/correctness/useExhaustiveDependencies: resetKey is the trigger
  useLayoutEffect(() => {
    const { width, contentWidth } = size();
    if (!width) return;
    const fitWidth = contentWidth
      ? ((width - pad * 2) / contentWidth) * 100
      : 100;
    const least = start === "read" && width < 640 ? 100 : 50;
    const zoom = Math.min(100, Math.max(fitWidth, least));
    const drawn = (contentWidth * zoom) / 100;
    setView({
      zoom,
      x: drawn < width - pad * 2 ? (width - drawn) / 2 : pad,
      y: pad,
    });
  }, [resetKey, size, start]);

  // The wheel and keys need listeners React can't make: non-passive, and
  // on the window.
  useEffect(() => {
    const box = viewport.current;
    if (!box) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const scale =
        event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
      const rect = box.getBoundingClientRect();
      if (event.ctrlKey || event.metaKey) {
        zoomAt(wheelZoom(current.current.zoom, event.deltaY * scale), {
          x: event.clientX - rect.left,
          y: event.clientY - rect.top,
        });
        return;
      }
      const dx = (event.shiftKey ? event.deltaY : event.deltaX) * scale;
      const dy = (event.shiftKey ? 0 : event.deltaY) * scale;
      setView((prev) => ({ ...prev, x: prev.x - dx, y: prev.y - dy }));
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const id = shortcutFor(event);
      if (id === "palette" && find.current) {
        event.preventDefault();
        find.current();
        return;
      }
      if (id && zoomShortcuts.has(id)) {
        event.preventDefault();
        zoomTo(id);
        return;
      }
      if (event.code === "Space" && !typing(event.target) && !event.repeat) {
        if (event.target instanceof HTMLButtonElement) return;
        event.preventDefault();
        space.current = true;
        setPan((prev) => prev ?? "ready");
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code !== "Space" || !space.current) return;
      space.current = false;
      setPan((prev) => (prev === "drag" ? prev : null));
    };
    // Safari's own pinch zooms the page; the canvas takes it instead.
    const onGesture = (event: Event) => event.preventDefault();
    box.addEventListener("wheel", onWheel, { passive: false });
    box.addEventListener("gesturestart", onGesture);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      box.removeEventListener("wheel", onWheel);
      box.removeEventListener("gesturestart", onGesture);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [zoomAt, zoomTo]);

  // Pointers: one pans once it has moved a few pixels (so a tap still
  // clicks), two pinch.
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<Gesture | null>(null);
  const local = (event: React.PointerEvent): Point => {
    const rect = viewport.current?.getBoundingClientRect();
    return {
      x: event.clientX - (rect?.left ?? 0),
      y: event.clientY - (rect?.top ?? 0),
    };
  };
  const panned = useRef(false);
  const startPinch = () => {
    const [a, b] = [...pointers.current.values()];
    if (!a || !b) return;
    panned.current = true;
    gesture.current = {
      kind: "pinch",
      distance: Math.max(1, distance(a, b)),
      mid: middle(a, b),
      view: current.current,
    };
  };

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-canvas">
      <section
        ref={viewport}
        aria-label={label}
        data-pan={pan ?? undefined}
        className="relative min-h-0 flex-1 touch-none select-none overflow-hidden data-[pan=drag]:cursor-grabbing data-[pan=ready]:cursor-grab"
        onPointerDown={(event) => {
          const point = local(event);
          if (event.pointerType === "mouse") {
            const onCard =
              event.target instanceof Element &&
              event.target.closest("a, button, input, [data-card]");
            const allowed =
              event.button === 1 ||
              (event.button === 0 && (space.current || !onCard));
            if (!allowed) return;
            if (event.button === 1) event.preventDefault();
          }
          pointers.current.set(event.pointerId, point);
          if (pointers.current.size === 1) panned.current = false;
          if (pointers.current.size === 2) startPinch();
          else if (pointers.current.size === 1)
            gesture.current = {
              kind: "pending",
              id: event.pointerId,
              start: point,
              view: current.current,
            };
        }}
        onPointerMove={(event) => {
          if (!pointers.current.has(event.pointerId)) return;
          const point = local(event);
          pointers.current.set(event.pointerId, point);
          const now = gesture.current;
          if (!now) return;
          if (now.kind === "pinch") {
            const [a, b] = [...pointers.current.values()];
            if (!a || !b) return;
            const mid = middle(a, b);
            const zoom = clampZoom(
              now.view.zoom * (distance(a, b) / now.distance),
            );
            // The canvas point under the fingers stays under them.
            const ratio = zoom / now.view.zoom;
            setView({
              zoom,
              x: mid.x - (now.mid.x - now.view.x) * ratio,
              y: mid.y - (now.mid.y - now.view.y) * ratio,
            });
            return;
          }
          if (now.id !== event.pointerId) return;
          if (now.kind === "pending") {
            if (distance(point, now.start) < 4) return;
            gesture.current = { ...now, kind: "pan" };
            panned.current = true;
            viewport.current?.setPointerCapture(event.pointerId);
            setPan("drag");
          }
          setView({
            zoom: now.view.zoom,
            x: now.view.x + point.x - now.start.x,
            y: now.view.y + point.y - now.start.y,
          });
        }}
        onPointerUp={(event) => end(event.pointerId)}
        onPointerCancel={(event) => end(event.pointerId)}
        onAuxClick={(event) => {
          if (event.button === 1) event.preventDefault();
        }}
        // A pan or pinch that ends on a card doesn't open it.
        onClickCapture={(event) => {
          if (!panned.current) return;
          panned.current = false;
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        <div
          ref={world}
          className="absolute top-0 left-0 w-max origin-top-left"
          style={{
            transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.zoom / 100})`,
          }}
        >
          <LiveCards.Provider value={view.zoom >= liveZoom}>
            {children}
          </LiveCards.Provider>
        </div>
      </section>
      <TooltipProvider delayDuration={300}>
        <FloatingToolbar aria-label="Zoom" className="gap-0.5 p-1.25">
          <Tooltip content={`Zoom out ${shortcutText("zoomOut")}`} side="top">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Zoom out"
              onClick={() => zoomTo("zoomOut")}
            >
              <Minus />
            </Button>
          </Tooltip>
          <ZoomMenu percent={view.zoom} zoomTo={zoomTo} />
          <Tooltip content={`Zoom in ${shortcutText("zoomIn")}`} side="top">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Zoom in"
              onClick={() => zoomTo("zoomIn")}
            >
              <Plus />
            </Button>
          </Tooltip>
        </FloatingToolbar>
      </TooltipProvider>
    </div>
  );

  function end(id: number) {
    pointers.current.delete(id);
    if (pointers.current.size === 2) return startPinch();
    const [left] = [...pointers.current.entries()];
    gesture.current = left
      ? {
          kind: "pan",
          id: left[0],
          start: left[1],
          view: current.current,
        }
      : null;
    if (!left) {
      setPan(space.current ? "ready" : null);
      // The click a pan ends with comes before this runs; a later one (a
      // middle-button or touch pan ends without one) is the user's.
      setTimeout(() => {
        panned.current = false;
      });
    }
  }
}

/** The zoom the canvas draws at, and the steps, as in the page editor. */
function ZoomMenu({
  percent,
  zoomTo,
}: {
  percent: number;
  zoomTo: (step: ShortcutId | number) => void;
}) {
  const shown = Math.round(percent);
  const item = (step: ShortcutId, label: string) => (
    <DropdownMenuItem onSelect={() => zoomTo(step)}>
      {label}
      <DropdownMenuShortcut>{shortcutText(step)}</DropdownMenuShortcut>
    </DropdownMenuItem>
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          className="w-17.5 justify-between px-2.5 tabular-nums"
          aria-label={`Zoom: ${shown}%`}
        >
          {shown}%
          <ChevronDown className="size-2!" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="center" className="min-w-48">
        {item("zoomIn", "Zoom in")}
        {item("zoomOut", "Zoom out")}
        {item("zoomFit", "Zoom to fit")}
        {item("zoom100", "Zoom to 100%")}
        <DropdownMenuSeparator />
        {[25, 50, 200].map((value) => (
          <DropdownMenuItem key={value} onSelect={() => zoomTo(value)}>
            {value}%
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
