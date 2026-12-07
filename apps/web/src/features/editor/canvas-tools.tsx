/*
 * The canvas's own pointer work (PRD 77, part A): ⇧-click adds to the
 * selection, a drag from the empty canvas selects an area (scrolling the
 * canvas near its sides), Space-drag and the middle button pan, and locked
 * layers stay out of reach: not selected, hovered, dragged or dropped into.
 * Listeners sit on the window's capture phase, so they run before the
 * blocks' own and the comments layer's.
 */
import {
  DefaultEventHandlers,
  type EditorStore,
  type NodeId,
  ROOT_NODE,
  useEditor,
} from "@craftjs/core";
import { toast } from "@repo/ui";
import { useContext, useEffect, useRef } from "react";
import { inOverlay, isTyping } from "./autosave";
import { layerLabel } from "./icons";
import { controls, lockedStays } from "./layer-actions";
import {
  type Box,
  childrenOf,
  edgeScroll,
  lockedAt,
  marqueePick,
  tidySelection,
  treeOf,
} from "./layer-ops";
import { layerAt, OverlayContext } from "./overlay";

/**
 * Craft's selection, with ⇧ (or ⌘) adding and removing on the canvas. Craft
 * decides a click's toggle from the selection as of its last canvas click;
 * this reads it as each press starts, so a selection made in Layers or by
 * keys toggles right too. Craft drags the whole selection, so a drag with a
 * locked layer in it doesn't start; and a drop over a locked layer (or
 * anything inside one) is worked out from the parent holding it, so it
 * lands beside the locked layer, never inside.
 */
class EditorHandlers extends DefaultEventHandlers {
  handlers() {
    const base = super.handlers();
    const store = this.options.store;
    const lockOn = (id: NodeId) => {
      const nodes = store.query.getNodes();
      return lockedAt((each) => nodes[each]?.data, id);
    };
    return {
      ...base,
      drag: (el: HTMLElement, id: NodeId) => {
        // Added before Craft's own, so it runs first on this element.
        const unbindCheck = this.addCraftEventListener(
          el,
          "dragstart",
          (event) => {
            const { query } = store;
            const selected = query.getEvent("selected").all();
            // What Craft is about to drag, worked out as it does.
            const ids = this.currentSelectedElementIds.includes(id)
              ? selected
              : this.options.isMultiSelectEnabled(event)
                ? [...selected, id]
                : [id];
            const locked = ids.map(lockOn).find((each) => each !== null);
            if (!locked) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            const nodes = query.getNodes();
            const data = nodes[locked]?.data;
            toast.error(
              lockedStays(data ? layerLabel(data, nodes).name : "This layer"),
              { id: "layers" },
            );
          },
        );
        const unbind = base.drag(el, id);
        return () => {
          unbindCheck();
          unbind();
        };
      },
      drop: (el: HTMLElement, targetId: NodeId) => {
        const unbindOver = this.addCraftEventListener(
          el,
          "dragover",
          (event) => {
            event.craft.stopPropagation();
            event.preventDefault();
            if (!this.positioner) return;
            const locked = lockOn(targetId);
            const target = locked
              ? store.query.getNodes()[locked]?.data.parent
              : targetId;
            if (!target) return;
            const indicator = this.positioner.computeIndicator(
              target,
              event.clientX,
              event.clientY,
            );
            if (indicator) store.actions.setIndicator(indicator);
          },
        );
        const unbindEnter = this.addCraftEventListener(
          el,
          "dragenter",
          (event) => {
            event.craft.stopPropagation();
            event.preventDefault();
          },
        );
        return () => {
          unbindOver();
          unbindEnter();
        };
      },
      select: (el: HTMLElement, id: NodeId) => {
        const note = () => {
          this.currentSelectedElementIds = store.query
            .getEvent("selected")
            .all();
        };
        el.addEventListener("mousedown", note, true);
        const unbind = base.select(el, id);
        return () => {
          el.removeEventListener("mousedown", note, true);
          unbind();
        };
      },
    };
  }
}

export const editorHandlers = (store: EditorStore) =>
  new EditorHandlers({
    store,
    removeHoverOnMouseleave: false,
    isMultiSelectEnabled: (event: MouseEvent) =>
      event.shiftKey || event.metaKey,
  });

/**
 * A content editor's canvas (PRD 83, part B): layers select and their words
 * change, but nothing drags, on the canvas or in from Insert.
 */
class ContentEditorHandlers extends EditorHandlers {
  handlers() {
    const none = () => () => undefined;
    return { ...super.handlers(), drag: none, create: none };
  }
}

export const contentEditorHandlers = (store: EditorStore) =>
  new ContentEditorHandlers({
    store,
    removeHoverOnMouseleave: false,
    isMultiSelectEnabled: () => false,
  });

// A drag shorter than this is a click.
const slop = 4;

/** Keys and pointers on the canvas: mount it inside the Canvas, over it. */
export function CanvasTools({ editable }: { editable: boolean }) {
  const overlay = useContext(OverlayContext);
  // The store's own actions (hover isn't among the public ones), the same
  // every render: useEditor's are new each time, and would restart a drag.
  const { store } = useEditor();
  const { actions, query } = store;
  const latest = useRef({ editable });
  latest.current = { editable };

  useEffect(() => {
    const scroller = overlay?.viewport.current;
    const layer = overlay?.layer.current;
    if (!scroller || !layer) return;
    const inCanvas = (target: EventTarget | null) =>
      target instanceof Node && scroller.contains(target);
    const inFrame = (target: EventTarget | null) =>
      target instanceof Element && !!target.closest(".page-editor-frame");
    // The scrollbars belong to the scroller, but aren't the empty canvas.
    const onScrollbar = (event: MouseEvent) => {
      const box = scroller.getBoundingClientRect();
      return (
        event.clientX - box.left >= scroller.clientWidth ||
        event.clientY - box.top >= scroller.clientHeight
      );
    };
    const emptyCanvas = (event: MouseEvent) =>
      (event.target === scroller ||
        (event.target instanceof HTMLElement &&
          !!event.target.dataset.canvas)) &&
      !onScrollbar(event);

    // A click that ends a drag isn't a click.
    const swallowNextClick = () => {
      const swallow = (event: Event) => {
        event.preventDefault();
        event.stopImmediatePropagation();
      };
      window.addEventListener("click", swallow, { capture: true, once: true });
      window.addEventListener("auxclick", swallow, {
        capture: true,
        once: true,
      });
      setTimeout(() => {
        window.removeEventListener("click", swallow, true);
        window.removeEventListener("auxclick", swallow, true);
      }, 0);
    };

    // ---- Pan: Space held (pointer over the canvas) or the middle button.
    let space = false;
    let pointerIn = false;
    let panning: { x: number; y: number; left: number; top: number } | null =
      null;
    const setPan = (state: "ready" | "drag" | null) => {
      if (state) scroller.dataset.pan = state;
      else delete scroller.dataset.pan;
    };
    const onPointerMove = (event: PointerEvent) => {
      pointerIn = inCanvas(event.target);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      // Escape mid-drag drops the area, before the editor's own Escape.
      if (event.key === "Escape" && marquee) {
        event.preventDefault();
        event.stopImmediatePropagation();
        stopMarquee?.("cancel");
        return;
      }
      if (event.code !== "Space" || event.metaKey || event.ctrlKey) return;
      if (isTyping(event.target) || inOverlay(event.target)) return;
      if (!space) {
        if (!pointerIn) return;
        // Only with focus on the page, the canvas or a link or button on
        // the page itself: Space presses a focused toolbar button, Layers
        // row, switch or select.
        const focus = event.target instanceof Element ? event.target : null;
        const free =
          !focus ||
          focus === document.body ||
          focus === document.documentElement ||
          scroller.contains(focus);
        if (!free) return;
        if (focus?.closest(controls) && !inFrame(focus)) return;
      }
      // Held over the canvas: no page scroll, no button press.
      event.preventDefault();
      if (space) return;
      space = true;
      if (!panning) setPan("ready");
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code !== "Space" || !space) return;
      event.preventDefault();
      space = false;
      if (!panning) setPan(null);
    };
    const onBlur = () => {
      space = false;
      if (!panning) setPan(null);
    };
    const startPan = (event: MouseEvent) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      panning = {
        x: event.clientX,
        y: event.clientY,
        left: scroller.scrollLeft,
        top: scroller.scrollTop,
      };
      setPan("drag");
      const move = (each: MouseEvent) => {
        if (!panning) return;
        scroller.scrollLeft = panning.left - (each.clientX - panning.x);
        scroller.scrollTop = panning.top - (each.clientY - panning.y);
      };
      const end = () => {
        panning = null;
        setPan(space ? "ready" : null);
        window.removeEventListener("mousemove", move, true);
        window.removeEventListener("mouseup", end, true);
        swallowNextClick();
      };
      window.addEventListener("mousemove", move, true);
      window.addEventListener("mouseup", end, true);
    };

    // ---- Locked layers: no selecting, dragging, hovering or editing on
    // the canvas. A press on one goes to its parent, as if it weren't there.
    // The target's layer, then up the tree: no look at every layer.
    const lockedOn = (target: EventTarget | null): string | null => {
      if (!inFrame(target)) return null;
      const id = layerAt(target);
      if (!id) return null;
      const nodes = query.getNodes();
      return lockedAt((each) => nodes[each]?.data, id);
    };

    // ---- The marquee: drag across the empty canvas to select an area.
    let marquee: {
      x: number;
      y: number;
      base: string[];
      box: HTMLDivElement | null;
      frame: number;
      /** The frame that scrolls the canvas while the pointer is near a side. */
      scroll: number;
      cx: number;
      cy: number;
    } | null = null;
    const boxOf = (id: string): Box | null => {
      const node = query.getNodes()[id];
      if (!node?.dom || node.data.hidden || node.data.custom?.locked)
        return null;
      const box = node.dom.getBoundingClientRect();
      return box.width === 0 && box.height === 0 ? null : box;
    };
    const drawMarquee = () => {
      if (!marquee) return;
      marquee.frame = 0;
      const view = scroller.getBoundingClientRect();
      // Kept in the canvas's own coordinates, so scrolling mid-drag works.
      const startX = marquee.x - scroller.scrollLeft + view.left;
      const startY = marquee.y - scroller.scrollTop + view.top;
      // The pointer's corner stops at the canvas's sides while it scrolls.
      const cx = Math.min(
        Math.max(marquee.cx, view.left),
        view.left + scroller.clientWidth,
      );
      const cy = Math.min(
        Math.max(marquee.cy, view.top),
        view.top + scroller.clientHeight,
      );
      const rect: Box = {
        left: Math.min(startX, cx),
        top: Math.min(startY, cy),
        right: Math.max(startX, cx),
        bottom: Math.max(startY, cy),
      };
      if (!marquee.box) {
        if (
          Math.abs(marquee.cx - startX) < slop &&
          Math.abs(marquee.cy - startY) < slop
        )
          return;
        const box = document.createElement("div");
        box.dataset.marquee = "true";
        box.className =
          "absolute top-0 left-0 rounded-[2px] border border-tint bg-tint/8";
        layer.append(box);
        marquee.box = box;
        scroller.style.userSelect = "none";
        document.getSelection()?.removeAllRanges();
        actions.setNodeEvent("hovered", []);
      }
      const origin = layer.getBoundingClientRect();
      Object.assign(marquee.box.style, {
        transform: `translate(${rect.left - origin.left}px, ${rect.top - origin.top}px)`,
        width: `${rect.right - rect.left}px`,
        height: `${rect.bottom - rect.top}px`,
      });
      const tree = treeOf(query);
      const picked = marqueePick(
        ROOT_NODE,
        (id) => childrenOf(tree, id),
        boxOf,
        rect,
      );
      actions.selectNode(tidySelection(tree, [...marquee.base, ...picked]));
    };
    const queueMarquee = () => {
      if (marquee && !marquee.frame)
        marquee.frame = requestAnimationFrame(drawMarquee);
    };
    // Near a side (or past it) the canvas scrolls under the area, each frame
    // until the pointer moves away or the canvas can't scroll further. Only
    // the way the area grows: one begun by a side doesn't scroll at once.
    const scrollMarquee = () => {
      if (!marquee) return;
      marquee.scroll = 0;
      if (!marquee.box) return;
      const view = scroller.getBoundingClientRect();
      const towards = (speed: number, pointer: number, from: number) =>
        Math.sign(speed) === Math.sign(pointer - from) ? speed : 0;
      const dx = towards(
        edgeScroll(marquee.cx, view.left, view.left + scroller.clientWidth),
        marquee.cx,
        marquee.x - scroller.scrollLeft + view.left,
      );
      const dy = towards(
        edgeScroll(marquee.cy, view.top, view.top + scroller.clientHeight),
        marquee.cy,
        marquee.y - scroller.scrollTop + view.top,
      );
      if (!dx && !dy) return;
      const { scrollLeft, scrollTop } = scroller;
      scroller.scrollBy(dx, dy);
      if (
        scroller.scrollLeft === scrollLeft &&
        scroller.scrollTop === scrollTop
      )
        return;
      marquee.scroll = requestAnimationFrame(scrollMarquee);
    };
    const queueScroll = () => {
      if (marquee && !marquee.scroll)
        marquee.scroll = requestAnimationFrame(scrollMarquee);
    };
    // Ends the area being drawn: cancelled, the selection is as it was;
    // dropped (the canvas going away), nothing changes.
    type End = "finish" | "cancel" | "drop";
    let stopMarquee: ((how: End) => void) | null = null;
    const startMarquee = (event: MouseEvent) => {
      const view = scroller.getBoundingClientRect();
      const before = query.getEvent("selected").all();
      marquee = {
        x: event.clientX - view.left + scroller.scrollLeft,
        y: event.clientY - view.top + scroller.scrollTop,
        // ⇧ adds the area to what's selected.
        base: event.shiftKey ? query.getEvent("selected").all() : [],
        box: null,
        frame: 0,
        scroll: 0,
        cx: event.clientX,
        cy: event.clientY,
      };
      const move = (each: MouseEvent) => {
        if (!marquee) return;
        marquee.cx = each.clientX;
        marquee.cy = each.clientY;
        queueMarquee();
        queueScroll();
      };
      const end = (how: End) => {
        window.removeEventListener("mousemove", move, true);
        window.removeEventListener("mouseup", finish, true);
        scroller.removeEventListener("scroll", queueMarquee);
        stopMarquee = null;
        if (!marquee) return;
        if (marquee.frame) cancelAnimationFrame(marquee.frame);
        if (marquee.scroll) cancelAnimationFrame(marquee.scroll);
        // Drawn once more as it ends, so a drag quicker than a frame counts.
        if (how === "finish") drawMarquee();
        if (marquee.box) {
          marquee.box.remove();
          scroller.style.userSelect = "";
        }
        if (how === "cancel") actions.selectNode(before);
        marquee = null;
      };
      const finish = () => end("finish");
      stopMarquee = end;
      window.addEventListener("mousemove", move, true);
      window.addEventListener("mouseup", finish, true);
      scroller.addEventListener("scroll", queueMarquee, { passive: true });
    };

    const onMouseDown = (event: MouseEvent) => {
      if (!inCanvas(event.target)) return;
      if (event.button === 1 || (event.button === 0 && space)) {
        if (!onScrollbar(event)) startPan(event);
        return;
      }
      if (!latest.current.editable) return;
      const locked = lockedOn(event.target);
      if (locked) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.shiftKey) return;
        const parent = query.getNodes()[locked]?.data.parent;
        actions.selectNode(parent ?? undefined);
        return;
      }
      if (event.button !== 0) return;
      if (emptyCanvas(event)) {
        startMarquee(event);
        return;
      }
      // ⇧-click adds to the selection: it doesn't select text too.
      if (event.shiftKey && inFrame(event.target) && !isTyping(event.target))
        event.preventDefault();
    };
    const stopOnLocked = (event: Event) => {
      if (!latest.current.editable || !lockedOn(event.target)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    const onMouseOver = (event: MouseEvent) => {
      if (!inCanvas(event.target)) return;
      // No hover outlines while panning or drawing an area.
      if (panning || marquee?.box) {
        event.stopImmediatePropagation();
        return;
      }
      if (!latest.current.editable || !lockedOn(event.target)) return;
      event.stopImmediatePropagation();
      actions.setNodeEvent("hovered", []);
    };

    const capture = { capture: true } as const;
    window.addEventListener("pointermove", onPointerMove, {
      capture: true,
      passive: true,
    });
    window.addEventListener("keydown", onKeyDown, capture);
    window.addEventListener("keyup", onKeyUp, capture);
    window.addEventListener("blur", onBlur);
    window.addEventListener("mousedown", onMouseDown, capture);
    window.addEventListener("click", stopOnLocked, capture);
    window.addEventListener("dblclick", stopOnLocked, capture);
    window.addEventListener("dragstart", stopOnLocked, capture);
    window.addEventListener("mouseover", onMouseOver, capture);
    return () => {
      window.removeEventListener("pointermove", onPointerMove, capture);
      window.removeEventListener("keydown", onKeyDown, capture);
      window.removeEventListener("keyup", onKeyUp, capture);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("mousedown", onMouseDown, capture);
      window.removeEventListener("click", stopOnLocked, capture);
      window.removeEventListener("dblclick", stopOnLocked, capture);
      window.removeEventListener("dragstart", stopOnLocked, capture);
      window.removeEventListener("mouseover", onMouseOver, capture);
      stopMarquee?.("drop");
      setPan(null);
    };
  }, [overlay, actions, query]);
  return null;
}
