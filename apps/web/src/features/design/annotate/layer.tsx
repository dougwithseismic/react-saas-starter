/*
 * Notes over a frame (PRD 111): each open note's numbered pin where it was
 * pinned, and in annotate mode, the component under the pointer outlined
 * and named, a click (or a tap) starting a note there. The frame is on the
 * app's own origin, so the layer reads where things are in it directly.
 *
 * A workshop frame is as tall as what it draws and the view around it
 * scrolls; compare's frames scroll inside, so there a drag or the wheel
 * over the layer scrolls the frame.
 */
import {
  type Annotation,
  type AnnotationElement,
  type AnnotationPin,
  type AnnotationStatus,
  type AnnotationView,
  annotationDrawnIn,
} from "@repo/contracts";
import { cn } from "@repo/ui";
import {
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { resolvePath, snap, stateRoot } from "./snap";

/** What one frame draws, for which notes it shows and where a pin lands. */
export type FrameSpot = {
  /** Tells the frames apart: a draft belongs to the one it was pinned on. */
  key: string;
  /** The one state it draws; every state when left out. */
  state?: string;
  width: number;
  theme: AnnotationPin["theme"];
  /** The reusable component's variant it draws; null for anything else. */
  variant: string | null;
  view: AnnotationView;
  scrollsInside?: boolean;
};

/** A note being written: where its pin is, before it's saved. */
export type PinDraft = {
  spot: FrameSpot;
  state: string | null;
  element: AnnotationElement;
  x: number;
  y: number;
  frameX: number;
  frameY: number;
  /** Where the pin is over the frame, scaled. */
  left: number;
  top: number;
  /** Where it is in the window, for the box to type in. */
  at: { x: number; y: number };
};

/** A pin's colour says where its note is with the agent. */
export const pinTone: Record<AnnotationStatus, string> = {
  open: "bg-tint text-white",
  waiting: "bg-warning text-black",
  in_progress: "bg-foreground text-background",
  ready: "bg-success text-white",
  resolved: "bg-(--fr-text-muted) text-white",
};

const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value));
/** A pointer that moved less than this between down and up tapped. */
const tapSlop = 8;

type Placed = { note: Annotation; left: number; top: number };
type Outline = {
  left: number;
  top: number;
  width: number;
  height: number;
  name: string;
};
const sameOutline = (a: Outline, b: Outline) =>
  (Object.keys(a) as (keyof Outline)[]).every((key) => a[key] === b[key]);

export function NoteLayer({
  frame,
  ready,
  scale,
  spot,
  notes,
  numbers,
  openId,
  annotating,
  name,
  draft,
  onPin,
  onOpen,
  onKey,
  register,
}: {
  frame: HTMLIFrameElement | null;
  ready: boolean;
  scale: number;
  spot: FrameSpot;
  notes: readonly Annotation[];
  numbers: ReadonlyMap<string, number>;
  openId: string | undefined;
  annotating: boolean;
  /** The component's name, for a click on nothing named inside it. */
  name: string;
  draft: PinDraft | null;
  onPin: (draft: PinDraft) => void;
  onOpen: (note: Annotation) => void;
  /** The view's keys, from a frame that has the keyboard. */
  onKey: (event: KeyboardEvent) => void;
  /** Watches a pin, so the panel can say its component is on screen. */
  register: (id: string) => (element: HTMLElement | null) => () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [placed, setPlaced] = useState<Placed[]>([]);
  const [outline, setOutline] = useState<Outline | null>(null);
  const shown = useMemo(
    () =>
      notes.filter(
        (note) =>
          !note.resolvedAt &&
          annotationDrawnIn(note.pin.view, spot.view) &&
          (note.variant ?? null) === spot.variant &&
          (spot.state === undefined || note.pin.state === spot.state),
      ),
    [notes, spot.variant, spot.state, spot.view],
  );

  // Where each pin is now: on its element if it's still there, or where it
  // was in its state's frame if not.
  const place = useCallback(() => {
    const doc = ready ? frame?.contentDocument : null;
    if (!doc) return setPlaced([]);
    const next: Placed[] = [];
    // Notes in one state share its root: found once a pass.
    const roots = new Map<string | null, Element | null>();
    for (const note of shown) {
      const { state } = note.pin;
      if (!roots.has(state)) roots.set(state, stateRoot(doc, state));
      const root = roots.get(state);
      if (!root) continue;
      const element = resolvePath(root, note.pin.element.path);
      const rect = element?.getBoundingClientRect();
      let x: number;
      let y: number;
      if (rect && (rect.width || rect.height)) {
        x = rect.left + rect.width * note.pin.x;
        y = rect.top + rect.height * note.pin.y;
      } else {
        const frameRect = root.getBoundingClientRect();
        x = frameRect.left + note.pin.frameX;
        y = frameRect.top + note.pin.frameY;
      }
      next.push({ note, left: x * scale, top: y * scale });
    }
    setPlaced(next);
  }, [frame, ready, shown, scale]);
  useLayoutEffect(place, [place]);
  // The newest of each, for listeners that stay put while they change.
  const latest = useRef({ place, onKey });
  latest.current = { place, onKey };

  // Again as the frame scrolls, resizes or redraws; and the view's keys
  // from inside it.
  useEffect(() => {
    const win = ready ? frame?.contentWindow : null;
    const doc = frame?.contentDocument;
    if (!win || !doc) return;
    let pending = 0;
    const later = () => {
      cancelAnimationFrame(pending);
      pending = requestAnimationFrame(() => latest.current.place());
    };
    const key = (event: KeyboardEvent) => latest.current.onKey(event);
    win.addEventListener("scroll", later, { passive: true });
    win.addEventListener("resize", later);
    win.addEventListener("keydown", key);
    const Observer =
      (win as unknown as { ResizeObserver?: typeof ResizeObserver })
        .ResizeObserver ?? ResizeObserver;
    const observer = new Observer(later);
    observer.observe(doc.documentElement);
    if (doc.body) observer.observe(doc.body);
    return () => {
      cancelAnimationFrame(pending);
      observer.disconnect();
      win.removeEventListener("scroll", later);
      win.removeEventListener("resize", later);
      win.removeEventListener("keydown", key);
    };
  }, [frame, ready]);

  // The open note's pin, brought into view once.
  const brought = useRef<string | null>(null);
  useEffect(() => {
    if (!openId || brought.current === openId) return;
    const pin = box.current?.querySelector<HTMLElement>(
      `[data-note-pin="${CSS.escape(openId)}"]`,
    );
    if (!pin) return;
    brought.current = openId;
    pin.scrollIntoView({ block: "center", inline: "nearest" });
    if (spot.scrollsInside && frame?.contentWindow) {
      const at = placed.find((each) => each.note.id === openId);
      if (at)
        frame.contentWindow.scrollBy(
          0,
          at.top / scale - frame.contentWindow.innerHeight / 2,
        );
    }
  }, [openId, placed, scale, spot.scrollsInside, frame]);
  if (!openId) brought.current = null;

  // The pointer, over the frame, in the frame's own pixels.
  const pointIn = (event: { clientX: number; clientY: number }) => {
    const rect = box.current?.getBoundingClientRect();
    if (!rect || !scale) return null;
    return {
      x: (event.clientX - rect.left) / scale,
      y: (event.clientY - rect.top) / scale,
    };
  };
  const under = (event: { clientX: number; clientY: number }) => {
    const point = pointIn(event);
    const target =
      point && frame?.contentDocument?.elementFromPoint(point.x, point.y);
    return point && target ? { point, snapped: snap(target, name) } : null;
  };

  const down = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const hovering = useRef(0);
  const onPointerMove = (event: ReactPointerEvent) => {
    const held = down.current;
    if (held) {
      const dx = event.clientX - held.x;
      const dy = event.clientY - held.y;
      if (Math.hypot(dx, dy) > tapSlop) held.moved = true;
      if (held.moved && spot.scrollsInside && frame?.contentWindow) {
        frame.contentWindow.scrollBy(-dx / scale, -dy / scale);
        held.x = event.clientX;
        held.y = event.clientY;
      }
      return;
    }
    if (event.pointerType === "touch") return;
    const at = { clientX: event.clientX, clientY: event.clientY };
    cancelAnimationFrame(hovering.current);
    hovering.current = requestAnimationFrame(() => {
      const found = under(at);
      if (!found) return setOutline(null);
      const rect = found.snapped.element.getBoundingClientRect();
      const next = {
        left: rect.left * scale,
        top: rect.top * scale,
        width: rect.width * scale,
        height: rect.height * scale,
        name: found.snapped.name,
      };
      // Still over the same part: nothing to draw again.
      setOutline((now) => (now && sameOutline(now, next) ? now : next));
    });
  };
  const onPointerDown = (event: ReactPointerEvent) => {
    if (event.button !== 0) return;
    if ((event.target as Element).closest("[data-note-pin]")) return;
    down.current = { x: event.clientX, y: event.clientY, moved: false };
  };
  const onPointerUp = (event: ReactPointerEvent) => {
    const held = down.current;
    down.current = null;
    if (!held || held.moved) return;
    const found = under(event);
    if (!found) return;
    const { point, snapped } = found;
    const rect = snapped.element.getBoundingClientRect();
    const rootRect = snapped.root.getBoundingClientRect();
    onPin({
      spot,
      state: snapped.state,
      element: { name: snapped.name, path: snapped.path },
      x: rect.width ? clamp((point.x - rect.left) / rect.width, 0, 1) : 0.5,
      y: rect.height ? clamp((point.y - rect.top) / rect.height, 0, 1) : 0.5,
      frameX: Math.round(clamp(point.x - rootRect.left, 0, 10_000)),
      frameY: Math.round(clamp(point.y - rootRect.top, 0, 1_000_000)),
      left: point.x * scale,
      top: point.y * scale,
      at: { x: event.clientX, y: event.clientY },
    });
  };
  const onWheel = (event: ReactWheelEvent) => {
    if (spot.scrollsInside)
      frame?.contentWindow?.scrollBy(
        event.deltaX / scale,
        event.deltaY / scale,
      );
  };

  return (
    // A pointer surface over the frame, only in annotate mode: the
    // keyboard way in is the panel, and the A key.
    <div
      ref={box}
      data-annotate-layer={spot.key}
      data-annotating={annotating || undefined}
      className={cn(
        "absolute inset-0 z-1 overflow-hidden",
        annotating ? "cursor-crosshair" : "pointer-events-none",
        annotating && spot.scrollsInside && "touch-none",
      )}
      onPointerMove={annotating ? onPointerMove : undefined}
      onPointerDown={annotating ? onPointerDown : undefined}
      onPointerUp={annotating ? onPointerUp : undefined}
      onPointerCancel={() => {
        down.current = null;
      }}
      onPointerLeave={() => setOutline(null)}
      onWheel={annotating ? onWheel : undefined}
    >
      {annotating && outline && (
        <div
          aria-hidden
          className="pointer-events-none absolute rounded-[3px] outline-2 outline-tint"
          style={{
            left: outline.left,
            top: outline.top,
            width: outline.width,
            height: outline.height,
          }}
        >
          <span className="absolute -top-5 left-0 whitespace-nowrap rounded-sm bg-tint px-1 font-[550] text-[10px] text-white leading-4">
            {outline.name}
          </span>
        </div>
      )}
      {placed.map(({ note, left, top }) => {
        const number = numbers.get(note.id) ?? 0;
        return (
          <PinButton
            key={note.id}
            id={note.id}
            register={register}
            label={`Note ${number} on ${note.pin.element.name}`}
            left={left}
            top={top}
            open={openId === note.id}
            tone={pinTone[note.status]}
            unread={note.unread}
            onClick={() => onOpen(note)}
          >
            {number}
          </PinButton>
        );
      })}
      {draft && (
        <span
          aria-hidden
          className="pointer-events-none absolute grid size-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-tint font-[650] text-[13px] text-white shadow-popover ring-2 ring-white"
          style={{ left: draft.left, top: draft.top }}
        >
          +
        </span>
      )}
    </div>
  );
}

/**
 * A pin: a number (or on the Map, an icon) to see, a thumb's width to tap.
 * `register` watches whether it's on screen.
 */
export function PinButton({
  id,
  register,
  label,
  title,
  left,
  top,
  open,
  tone,
  unread,
  big = false,
  onClick,
  children,
}: {
  id: string;
  register?: (id: string) => (element: HTMLElement | null) => () => void;
  label: string;
  title?: string;
  left: number;
  top: number;
  open: boolean;
  tone: string;
  unread: boolean;
  /** Larger, for the Map's cards. */
  big?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  const watch = useMemo(() => register?.(id), [register, id]);
  return (
    <button
      ref={watch}
      type="button"
      data-note-pin={id}
      aria-label={label}
      title={title}
      aria-pressed={open}
      onClick={onClick}
      className="pointer-events-auto absolute grid size-11 -translate-x-1/2 -translate-y-1/2 place-items-center outline-none [&:focus-visible>span]:ring-2 [&:focus-visible>span]:ring-ring"
      style={{ left, top }}
    >
      <span
        className={cn(
          "relative grid place-items-center rounded-full font-[650] text-[11px] tabular-nums shadow-popover ring-2 ring-white transition-transform",
          big ? "size-8" : "size-6",
          tone,
          open && "scale-125 ring-tint",
        )}
      >
        {children}
        {unread && (
          <span
            className={cn(
              "absolute -top-0.5 -right-0.5 rounded-full bg-destructive ring-1 ring-white",
              big ? "size-2.5" : "size-2",
            )}
          />
        )}
      </span>
    </button>
  );
}
