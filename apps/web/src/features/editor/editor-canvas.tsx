import { useEditor } from "@craftjs/core";
import type { Page } from "@repo/contracts";
import {
  Button,
  ContextMenu,
  ContextMenuTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@repo/ui";
import { ChevronDown } from "lucide-react";
import {
  type ReactNode,
  type Ref,
  type RefObject,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useUiStore } from "../../stores/ui-store";
import { useContentOnly } from "./content-mode";
import type { CanvasFrame, CanvasView } from "./editor-types";
import { useImageDrop } from "./image-drop";
import { keepTextMenu } from "./layer-actions";
import { clampZoom, stepZoom, wheelZoom } from "./layer-ops";
import { OverlayContext } from "./overlay";
import { shortcutText } from "./shortcuts";

export function Canvas({
  page,
  viewport,
  height,
  note,
  zoom,
  onZoom,
  view,
  menu,
  inert,
  preview,
  aside,
  banner,
  drop = true,
  children,
}: {
  page: Pick<Page, "title">;
  viewport: CanvasFrame;
  /**
   * A screen's height (an overlay's stage, PRD 88): the frame is that tall
   * and fits whole, instead of growing with the page.
   */
  height?: number;
  /** Said beside the frame's name, above it. */
  note?: ReactNode;
  zoom: number | "fit";
  /** Lets ⌘/Ctrl and the wheel, or a pinch, zoom it around the pointer. */
  onZoom?: (zoom: number | "fit") => void;
  view?: Ref<CanvasView>;
  /** A right-click menu on the canvas. */
  menu?: { content: ReactNode; disabled: boolean };
  /** Out of reach: under a panel's sheet on a phone. */
  inert?: boolean;
  preview: boolean;
  /** Floats over the canvas, with the overlay layer to draw on. */
  aside?: ReactNode;
  /** Image files dropped on it become Image layers (not an email's). */
  drop?: boolean;
  /** A bar between the frame's name and the frame, as wide as the frame. */
  banner?: ReactNode;
  children: ReactNode;
}) {
  const width = viewport.width;
  const scroller = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(1);
  // Measured before the first paint, then on every resize: waiting for the
  // observer's first call drew a canvas that had just opened (after Detach
  // all and delete, say) at 100% for a frame before it fitted.
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    // The room around the frame: its sides, and its label and the toolbar.
    const measure = () => {
      if (element.clientWidth === 0) return;
      setFit(
        Math.max(
          0.1,
          Math.min(
            1,
            (element.clientWidth - 80) / width,
            height ? (element.clientHeight - 200) / height : 1,
          ),
        ),
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [width, height]);
  const scale = zoom === "fit" ? fit : zoom / 100;
  // Several selected: their outlines go without name tags.
  const { actions, several } = useEditor((state) => ({
    several: state.events.selected.size > 1,
  }));
  const overlay = useMemo(() => ({ layer, viewport: scroller }), []);
  // A content editor's canvas takes no new layers, dropped files included.
  const contentOnly = useContentOnly();
  const dropping = useImageDrop(scroller, drop && !preview && !contentOnly);
  // Clicking the empty canvas clears the selection, as in Framer (⇧ keeps
  // it, to add an area to it).
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const clear = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (event.shiftKey) return;
      if (target === element || target.dataset.canvas) actions.selectNode();
    };
    element.addEventListener("mousedown", clear);
    return () => element.removeEventListener("mousedown", clear);
  }, [actions]);

  // Zooming around a point: the spot under it stays put as the scale
  // changes. The point waits here until the new scale is drawn.
  const live = useRef({ scale, fit, onZoom });
  live.current = { scale, fit, onZoom };
  const anchor = useRef<{
    x: number;
    y: number;
    fx: number;
    fy: number;
    percent: number;
  } | null>(null);
  const zoomTo = useCallback(
    (next: number | "fit", at?: { x: number; y: number }) => {
      const { scale, fit, onZoom } = live.current;
      if (!onZoom) return;
      const resolved = next === "fit" ? "fit" : clampZoom(next);
      const target = resolved === "fit" ? fit : resolved / 100;
      const element = scroller.current;
      const box = frame.current?.getBoundingClientRect();
      const pending = anchor.current ? anchor.current.percent / 100 : scale;
      if (element && box && Math.abs(target - pending) > 1e-4) {
        const bounds = element.getBoundingClientRect();
        const x = at?.x ?? bounds.left + element.clientWidth / 2;
        const y = at?.y ?? bounds.top + element.clientHeight / 2;
        anchor.current = {
          x,
          y,
          fx: (x - box.left) / scale,
          fy: (y - box.top) / scale,
          percent: target * 100,
        };
      }
      onZoom(resolved);
    },
    [],
  );
  useImperativeHandle(
    view,
    () => ({
      percent: () => anchor.current?.percent ?? live.current.scale * 100,
      zoom: zoomTo,
    }),
    [zoomTo],
  );
  useLayoutEffect(() => {
    const point = anchor.current;
    const element = scroller.current;
    const box = frame.current?.getBoundingClientRect();
    if (!point || Math.abs(point.percent - scale * 100) > 0.01) return;
    anchor.current = null;
    if (!element || !box) return;
    element.scrollLeft += box.left + point.fx * scale - point.x;
    element.scrollTop += box.top + point.fy * scale - point.y;
  });
  // The toolbar shows the zoom the canvas draws at.
  const zoomable = !!onZoom;
  useEffect(() => {
    if (zoomable) useUiStore.getState().setEditorScale(scale * 100);
  }, [zoomable, scale]);
  // ⌘/Ctrl and the wheel, or a pinch (Safari's gestures too), zoom it.
  useEffect(() => {
    const element = scroller.current;
    if (!element || !zoomable) return;
    let gesture: number | null = null;
    const percent = () => anchor.current?.percent ?? live.current.scale * 100;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      if (gesture !== null) return;
      const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
      zoomTo(wheelZoom(percent(), delta), {
        x: event.clientX,
        y: event.clientY,
      });
    };
    type Gesture = Event & { scale: number; clientX: number; clientY: number };
    const start = (event: Event) => {
      event.preventDefault();
      gesture = percent();
    };
    const change = (event: Event) => {
      event.preventDefault();
      const { scale, clientX, clientY } = event as Gesture;
      if (gesture !== null)
        zoomTo(clampZoom(gesture * scale), { x: clientX, y: clientY });
    };
    const end = (event: Event) => {
      event.preventDefault();
      gesture = null;
    };
    element.addEventListener("wheel", wheel, { passive: false });
    element.addEventListener("gesturestart", start);
    element.addEventListener("gesturechange", change);
    element.addEventListener("gestureend", end);
    return () => {
      element.removeEventListener("wheel", wheel);
      element.removeEventListener("gesturestart", start);
      element.removeEventListener("gesturechange", change);
      element.removeEventListener("gestureend", end);
    };
  }, [zoomable, zoomTo]);
  const scheme = useUiStore((state) => state.editorScheme);
  const canvas = (
    <div
      ref={scroller}
      inert={inert}
      // A field or inline text keeps the browser's own menu.
      onContextMenuCapture={keepTextMenu}
      // Space or the middle button pans (PRD 77): a hand, over the page too.
      className="absolute inset-0 overflow-auto data-[pan=drag]:cursor-grabbing data-[pan=ready]:cursor-grab data-[pan]:**:pointer-events-none"
    >
      <div
        data-canvas="true"
        className="flex min-h-full w-max min-w-full flex-col items-center px-10 pt-10 pb-30"
      >
        {!preview && (
          <div
            data-canvas="true"
            className="mb-2.5 flex h-7.5 items-center gap-2.5 self-center rounded-[10px] bg-[#9999991f] p-1.25 pr-2.5"
            style={{ width: Math.round(width * scale) }}
          >
            <span className="flex size-5 items-center justify-center rounded-sm bg-button text-muted-foreground">
              <viewport.icon className="size-3" />
            </span>
            <span className="truncate font-[550] text-muted-foreground">
              {page.title}
            </span>
            {note && (
              <span className="truncate text-muted-foreground opacity-72">
                {note}
              </span>
            )}
            <span className="ml-auto shrink-0 text-muted-foreground tabular-nums opacity-72">
              {height ? `${width} × ${height}` : width}
            </span>
          </div>
        )}
        {!preview && banner && (
          <div
            className="mb-2.5 self-center"
            style={{ width: Math.round(width * scale) }}
          >
            {banner}
          </div>
        )}
        {/* Isolated, so the page's own stacking (a sticky nav, an
            overlay's stage) stays under the selection layer. */}
        <div
          ref={frame}
          // Light, or dark when previewing the site's dark mode (PRD 77).
          data-scheme={scheme}
          className="page-editor-frame isolate shrink-0 shadow-[0_0_0_1px_#0000000d,0_2px_8px_#00000014]"
          style={{
            width,
            zoom: scale,
            ...(height
              ? { height, position: "relative", overflow: "clip" }
              : {}),
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
  return (
    <OverlayContext.Provider value={overlay}>
      <div className="relative min-w-0 flex-1 bg-canvas">
        {menu ? (
          <ContextMenu>
            <ContextMenuTrigger asChild disabled={menu.disabled}>
              {canvas}
            </ContextMenuTrigger>
            {menu.content}
          </ContextMenu>
        ) : (
          canvas
        )}
        <div
          ref={layer}
          aria-hidden
          data-several={several || undefined}
          className="group/layer pointer-events-none absolute inset-0 overflow-hidden"
        />
        {dropping && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-3 z-20 flex items-start justify-center rounded-xl border-2 border-tint border-dashed bg-tint/5 pt-5"
          >
            <span className="rounded-md bg-panel px-2.5 py-1.5 font-[550] text-foreground shadow-toolbar">
              Drop to add an image here
            </span>
          </div>
        )}
        {aside}
      </div>
    </OverlayContext.Provider>
  );
}

/** The page editor's canvas, at the zoom this tab keeps (PRD 77, part A). */
export function ZoomedCanvas(
  props: Omit<Parameters<typeof Canvas>[0], "zoom" | "onZoom">,
) {
  const zoom = useUiStore((state) => state.editorZoom);
  const setZoom = useUiStore((state) => state.setEditorZoom);
  return <Canvas {...props} zoom={zoom} onZoom={setZoom} />;
}

export type ZoomStep = "zoomIn" | "zoomOut" | "zoomFit" | "zoom100";

/** Zooms the canvas a step, to fit or to 100%. */
export function zoomCanvas(view: CanvasView | null, step: ZoomStep) {
  if (!view) return;
  if (step === "zoomFit") view.zoom("fit");
  else if (step === "zoom100") view.zoom(100);
  else view.zoom(stepZoom(view.percent(), step === "zoomIn" ? 1 : -1));
}

/** The toolbar's zoom: the level it draws at, and the steps. */
export function ZoomMenu({ view }: { view: RefObject<CanvasView | null> }) {
  const scale = Math.round(useUiStore((state) => state.editorScale));
  const fitting = useUiStore((state) => state.editorZoom === "fit");
  const item = (step: ZoomStep, label: string) => (
    <DropdownMenuItem onSelect={() => zoomCanvas(view.current, step)}>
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
          aria-label={`Zoom: ${fitting ? "fit, " : ""}${scale}%`}
        >
          {scale}%
          <ChevronDown className="size-2!" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="center" className="min-w-48">
        {item("zoomIn", "Zoom in")}
        {item("zoomOut", "Zoom out")}
        {item("zoomFit", "Zoom to fit")}
        {item("zoom100", "Zoom to 100%")}
        <DropdownMenuSeparator />
        {[50, 200].map((value) => (
          <DropdownMenuItem
            key={value}
            onSelect={() => view.current?.zoom(value)}
          >
            {value}%
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
