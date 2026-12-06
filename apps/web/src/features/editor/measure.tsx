/*
 * Measurements on the canvas (PRD 130): the selected layer's size under its
 * outline, and its padding, margin or gaps shaded with their pixels while
 * the Style panel's row for one is pointed at or edited. All of it is read
 * from the layer as the canvas draws it, in layout pixels whatever the
 * zoom, and none of it is part of the page.
 */
import { cn } from "@repo/ui";
import {
  type ReactNode,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

export type MeasureKind = "padding" | "margin" | "gap";

/** Which space the canvas is showing, set by the Style panel's rows. */
function createMeasure() {
  let kind: MeasureKind | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();
  const put = (next: MeasureKind | null) => {
    if (next === kind) return;
    kind = next;
    for (const listener of listeners) listener();
  };
  return {
    get: () => kind,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    show(next: MeasureKind) {
      clearTimeout(timer);
      put(next);
    },
    /** Hides it after a moment, so an edit can be seen landing. */
    hide(next: MeasureKind) {
      // Another kind's rows going away don't hide the one on show.
      if (kind !== next) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (kind === next) put(null);
      }, 700);
    },
  };
}
export const measure = createMeasure();

const useMeasure = () =>
  useSyncExternalStore(measure.subscribe, measure.get, () => null);

/** Rows that show a space on the canvas while pointed at or focused. */
export function Measures({
  kind,
  children,
}: {
  kind: MeasureKind;
  children: ReactNode;
}) {
  useEffect(() => () => measure.hide(kind), [kind]);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: only watches where the pointer and focus are
    <div
      data-measures={kind}
      onPointerEnter={() => measure.show(kind)}
      onPointerLeave={(event) => {
        // A field being typed in keeps its space on show.
        if (!event.currentTarget.contains(document.activeElement))
          measure.hide(kind);
      }}
      onFocus={() => measure.show(kind)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          measure.hide(kind);
      }}
    >
      {children}
    </div>
  );
}

/** The canvas zoom a layer is drawn at (1 on the live site). */
export function zoomOf(dom: Element) {
  const frame = dom.closest<HTMLElement>(".page-editor-frame");
  return Number(frame?.style.zoom) || 1;
}

const px = (value: string) => Number.parseFloat(value) || 0;
/** A length for a badge: whole pixels, or one decimal when it has one. */
export const pixels = (value: number) => String(Math.round(value * 10) / 10);

/**
 * A layer's computed values for these CSS properties, as the canvas draws
 * it now: "24", "1172", "0.5". Read after each paint the layer changes in.
 */
export function useMeasured<K extends string>(
  dom: HTMLElement | null,
  keys: readonly K[],
): Partial<Record<K, string>> {
  const [values, setValues] = useState<Partial<Record<K, string>>>({});
  const list = keys.join(",");
  useEffect(() => {
    if (!dom || !list) return;
    let frame = 0;
    const read = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const style = getComputedStyle(dom);
        const zoom = zoomOf(dom);
        const box = dom.getBoundingClientRect();
        const next: Partial<Record<K, string>> = {};
        for (const key of list.split(",") as K[]) {
          if (key === "width") next[key] = pixels(box.width / zoom);
          else if (key === "height") next[key] = pixels(box.height / zoom);
          else {
            const value = style.getPropertyValue(
              key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`),
            );
            const number = /^-?\d+(\.\d+)?(px)?$/.test(value)
              ? pixels(px(value))
              : value === "normal"
                ? "0"
                : "";
            if (number) next[key] = number;
          }
        }
        setValues((before) =>
          JSON.stringify(before) === JSON.stringify(next) ? before : next,
        );
      });
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(dom);
    // Padding and gaps change without the box resizing.
    const timer = setInterval(read, 400);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      clearInterval(timer);
    };
  }, [dom, list]);
  return values;
}

/** A layer's computed value for one CSS property, as text ("Inter, sans-serif"). */
export function useComputedText(dom: HTMLElement | null, property: string) {
  const read = () =>
    dom ? getComputedStyle(dom).getPropertyValue(property) : "";
  // Read at once, so the row is there on the panel's first frame.
  const [value, setValue] = useState(read);
  // biome-ignore lint/correctness/useExhaustiveDependencies: read follows dom and property
  useEffect(() => {
    setValue(read());
    if (!dom) return;
    // A text style or a breakpoint changes it without the layer's own edit.
    const timer = setInterval(() => setValue(read()), 800);
    return () => clearInterval(timer);
  }, [dom, property]);
  return value;
}

type Band = {
  key: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Layout pixels. */
  size: number;
};
type Metrics = {
  width: number;
  height: number;
  /** What the bands measure: they're drawn only for the kind on show. */
  kind: MeasureKind | null;
  bands: Band[];
};

const flows = (element: Element): element is HTMLElement => {
  if (!(element instanceof HTMLElement)) return false;
  const style = getComputedStyle(element);
  return (
    style.display !== "none" &&
    style.position !== "absolute" &&
    style.position !== "fixed"
  );
};

/** The layer's box and the bands of `kind`, in screen pixels from its corner. */
function read(dom: HTMLElement, kind: MeasureKind | null): Metrics {
  const zoom = zoomOf(dom);
  const box = dom.getBoundingClientRect();
  const out: Metrics = {
    width: box.width / zoom,
    height: box.height / zoom,
    kind,
    bands: [],
  };
  if (!kind) return out;
  const style = getComputedStyle(dom);
  const edge = (name: string) =>
    ["Top", "Right", "Bottom", "Left"].map((side) =>
      px(style.getPropertyValue(`${name}-${side.toLowerCase()}`)),
    ) as [number, number, number, number];
  const band = (key: string, x: number, y: number, w: number, h: number) => {
    const size = (key === "top" || key === "bottom" ? h : w) / zoom;
    if (w > 0.5 && h > 0.5) out.bands.push({ key, x, y, w, h, size });
  };
  if (kind === "padding") {
    const [bt, br, bb, bl] = [
      "border-top-width",
      "border-right-width",
      "border-bottom-width",
      "border-left-width",
    ].map((name) => px(style.getPropertyValue(name)) * zoom) as [
      number,
      number,
      number,
      number,
    ];
    const [t, r, b, l] = edge("padding").map((n) => n * zoom) as [
      number,
      number,
      number,
      number,
    ];
    const w = box.width - bl - br;
    const h = box.height - bt - bb;
    band("top", bl, bt, w, t);
    band("bottom", bl, bt + h - b, w, b);
    band("left", bl, bt + t, l, h - t - b);
    band("right", bl + w - r, bt + t, r, h - t - b);
  } else if (kind === "margin") {
    const [t, r, b, l] = edge("margin").map((n) => Math.max(0, n) * zoom) as [
      number,
      number,
      number,
      number,
    ];
    band("top", 0, -t, box.width, t);
    band("bottom", 0, box.height, box.width, b);
    band("left", -l, 0, l, box.height);
    band("right", box.width, 0, r, box.height);
  } else {
    const children = [...dom.children].filter(flows).slice(0, 80);
    const pl = (px(style.borderLeftWidth) + px(style.paddingLeft)) * zoom;
    const pr = (px(style.borderRightWidth) + px(style.paddingRight)) * zoom;
    children.forEach((child, index) => {
      const next = children[index + 1];
      if (!next) return;
      const a = child.getBoundingClientRect();
      const b = next.getBoundingClientRect();
      const top = Math.min(a.top, b.top);
      const bottom = Math.max(a.bottom, b.bottom);
      const beside = Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top);
      if (beside && b.left - a.right > 0.5) {
        const w = b.left - a.right;
        out.bands.push({
          key: `gap-${index}`,
          x: a.right - box.left,
          y: top - box.top,
          w,
          h: bottom - top,
          size: w / zoom,
        });
      } else if (b.top - a.bottom > 0.5) {
        const h = b.top - a.bottom;
        out.bands.push({
          key: `gap-${index}`,
          x: pl,
          y: a.bottom - box.top,
          w: box.width - pl - pr,
          h,
          size: h / zoom,
        });
      }
    });
  }
  return out;
}

function useMetrics(dom: HTMLElement, kind: MeasureKind | null) {
  const [metrics, setMetrics] = useState<Metrics>(() => read(dom, kind));
  const last = useRef("");
  useEffect(() => {
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const next = read(dom, kind);
        const text = JSON.stringify(next);
        if (text === last.current) return;
        last.current = text;
        setMetrics(next);
      });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(dom);
    window.addEventListener("scroll", update, { passive: true, capture: true });
    // An edit changes padding and gaps without resizing the layer.
    const timer = setInterval(update, kind ? 120 : 400);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("scroll", update, { capture: true });
      clearInterval(timer);
    };
  }, [dom, kind]);
  return metrics;
}

const tones: Record<MeasureKind, { fill: string; badge: string }> = {
  padding: { fill: "#00c26e", badge: "bg-[#00a35c]" },
  margin: { fill: "#ff8a00", badge: "bg-[#e07800]" },
  gap: { fill: "#ee44dd", badge: "bg-[#dd33cc]" },
};

/**
 * Drawn inside the selection's outline box, which is the layer's box in
 * screen space: the bands of the space on show, and the size badge.
 */
export function Measurements({ dom }: { dom: HTMLElement }) {
  const kind = useMeasure();
  const metrics = useMetrics(dom, kind);
  const { width, height } = metrics;
  // For a frame after the kind changes the bands are still the last one's.
  const bands = metrics.kind === kind ? metrics.bands : [];
  const tone = kind ? tones[kind] : null;
  return (
    <>
      {tone &&
        bands.map((band) => (
          <div
            key={band.key}
            data-measure={kind}
            data-side={band.key}
            data-size={pixels(band.size)}
            className="absolute flex items-center justify-center"
            style={{
              left: band.x - 1,
              top: band.y - 1,
              width: band.w,
              height: band.h,
              background: `repeating-linear-gradient(135deg, ${tone.fill}59 0 1px, ${tone.fill}26 1px 5px)`,
            }}
          >
            <span
              className={cn(
                "z-1 rounded-[3px] px-1 py-px font-[550] text-[10px] text-white tabular-nums leading-3.5",
                tone.badge,
              )}
            >
              {pixels(band.size)}
            </span>
          </div>
        ))}
      <div
        data-measure="size"
        className={cn(
          "-translate-x-1/2 absolute top-full left-1/2 whitespace-nowrap rounded-[3px] bg-tint px-1 py-px font-[550] text-[10px] text-white tabular-nums leading-3.5 group-data-several/layer:hidden",
          // Clear of a bottom band's own badge.
          kind ? "mt-3.5" : "mt-1.5",
        )}
      >
        {Math.round(width)} × {Math.round(height)}
      </div>
    </>
  );
}
