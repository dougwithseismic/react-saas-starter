import { ROOT_NODE, useNode } from "@craftjs/core";
import { cn } from "@repo/ui";
import { AppWindow, type LucideIcon } from "lucide-react";
import {
  createContext,
  type ReactElement,
  type RefObject,
  useContext,
  useLayoutEffect,
  useRef,
} from "react";
import { createPortal } from "react-dom";
import { type LayerNamer, layerIcon, layerLabel } from "./icons";
import { Measurements } from "./measure";

// Each layer's element on the canvas, back to its id, so an event's target
// finds its layer by walking up (the locks look on every pointer move).
const layerElements = new WeakMap<Element, string>();

/** The layer an element on the canvas belongs to: the nearest one up. */
export function layerAt(target: EventTarget | null): string | null {
  for (
    let at = target instanceof Element ? target : null;
    at;
    at = at.parentElement
  ) {
    const id = layerElements.get(at);
    if (id) return id;
    if (at.classList.contains("page-editor-frame")) break;
  }
  return null;
}

// The layer the selection outline draws on, and the canvas it tracks.
export const OverlayContext = createContext<{
  layer: RefObject<HTMLDivElement | null>;
  viewport: RefObject<HTMLDivElement | null>;
} | null>(null);

/**
 * Keeps an element on the overlay layer over a block's box as the canvas
 * scrolls, zooms and resizes, so its outline stays 1px at any zoom.
 */
export function useOverlayBox(dom: HTMLElement | null) {
  const overlay = useContext(OverlayContext);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const layer = overlay?.layer.current;
    const viewport = overlay?.viewport.current;
    if (!layer || !viewport || !dom) return;
    let frame = 0;
    const place = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const element = ref.current;
        if (!element) return;
        const box = dom.getBoundingClientRect();
        const origin = layer.getBoundingClientRect();
        Object.assign(element.style, {
          transform: `translate(${box.left - origin.left}px, ${box.top - origin.top}px)`,
          width: `${box.width}px`,
          height: `${box.height}px`,
          visibility:
            box.bottom < origin.top || box.top > origin.bottom
              ? "hidden"
              : "visible",
        });
      });
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(dom);
    observer.observe(viewport);
    // The canvas scrolls in the editor; on the live site the window does.
    window.addEventListener("scroll", place, { passive: true, capture: true });
    window.addEventListener("resize", place);
    const timer = setInterval(place, 250);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("scroll", place, { capture: true });
      window.removeEventListener("resize", place);
      clearInterval(timer);
    };
  }, [dom, overlay]);
  return ref;
}

/**
 * Framer's selection chrome, drawn in screen space so it stays 1px at any
 * zoom: a tint outline, and for the selection an 18px label above it.
 */
function NodeBox({
  dom,
  name,
  Icon,
  selected,
  label,
}: {
  dom: HTMLElement;
  name: string;
  Icon: LucideIcon;
  selected: boolean;
  label: boolean;
}) {
  const ref = useOverlayBox(dom);
  return (
    <div
      ref={ref}
      data-overlay={selected ? "selected" : "hovered"}
      className={cn(
        "absolute top-0 left-0 border border-tint",
        !selected && "border-tint/50",
      )}
    >
      {selected && label && (
        // With several selected, the outlines go without name tags.
        <div className="-top-5.5 absolute left-[-1px] flex h-4.5 items-center gap-1 whitespace-nowrap rounded-sm bg-tint py-0.75 pr-1.25 pl-0.75 font-[550] text-[10px] text-white leading-none group-data-several/layer:hidden">
          <Icon className="size-3" />
          {name}
        </div>
      )}
      {/* The selection's size, and the space a Style row is showing. */}
      {selected && <Measurements dom={dom} />}
    </div>
  );
}

/**
 * Wraps every block in the editor: outlines on hover and selection, plus the
 * label. The page itself has none, but an overlay's frame (PRD 88) does: it
 * outlines the box the overlay sits in.
 */
export function RenderNode({ render }: { render: ReactElement }) {
  const { id, dom, name, Icon, selected, hovered, labelled } = useNode(
    (node) => ({
      dom: node.dom,
      name: layerLabel(node.data).name,
      Icon: layerIcon(node.data),
      labelled: (node.data.type as LayerNamer | undefined)?.labelled === true,
      selected: node.events.selected,
      hovered: node.events.hovered,
    }),
  );
  useLayoutEffect(() => {
    if (!dom) return;
    layerElements.set(dom, id);
    return () => {
      if (layerElements.get(dom) === id) layerElements.delete(dom);
    };
  }, [dom, id]);
  const overlay = useContext(OverlayContext);
  const layer = overlay?.layer.current;
  const root = id === ROOT_NODE;
  const box = root ? dom?.closest<HTMLElement>(".site-overlay-frame") : dom;
  return (
    <>
      {render}
      {(selected || hovered) && box && layer
        ? createPortal(
            <NodeBox
              dom={box}
              name={root ? "Frame" : name}
              Icon={root ? AppWindow : Icon}
              selected={selected}
              label={root || !labelled}
            />,
            layer,
          )
        : null}
    </>
  );
}
