import { ROOT_NODE, useEditor } from "@craftjs/core";
import {
  type CommentAnchor,
  commentText,
  type PageCommentThread,
} from "@repo/contracts";
import { Avatar, cn, toast } from "@repo/ui";
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { OverlayContext } from "../overlay";
import { CommentsSheet } from "./panel";
import { type Box, placeCard, placePin } from "./pins";
import { type CommentsState, shownThreads } from "./state";
import { DraftCard, ThreadCard } from "./thread";

const phone = "(max-width: 767px)";
function usePhone() {
  return useSyncExternalStore(
    (change) => {
      const query = window.matchMedia(phone);
      query.addEventListener("change", change);
      return () => query.removeEventListener("change", change);
    },
    () => window.matchMedia(phone).matches,
    () => false,
  );
}

// A pin's size, outside comment mode and in it.
const pinSize = { small: 18, large: 30 };

/**
 * The chrome over the canvas that pins and the card keep clear of, in the
 * layer's coordinates: the canvas toolbar, whatever else is laid over the
 * canvas (suggested edits, the old site's images), and the layer's own
 * buttons (the comments list on narrow windows).
 */
function chromeOver(container: HTMLElement, origin: DOMRect): Box[] {
  const found: Element[] = [
    ...(container.closest("main") ?? document).querySelectorAll(
      '[data-slot="floating-toolbar"]',
    ),
    ...container.querySelectorAll("[data-canvas-chrome]"),
  ];
  for (const element of container.parentElement?.children ?? []) {
    if (element === container) continue;
    const style = getComputedStyle(element);
    if (
      (style.position === "absolute" || style.position === "fixed") &&
      style.pointerEvents !== "none" &&
      style.visibility !== "hidden" &&
      Number(style.zIndex) > 0
    )
      found.push(element);
  }
  const boxes: Box[] = [];
  for (const element of found) {
    const rect = element.getBoundingClientRect();
    if (!rect.width || !rect.height) continue;
    boxes.push({
      left: rect.left - origin.left,
      top: rect.top - origin.top,
      right: rect.right - origin.left,
      bottom: rect.bottom - origin.top,
    });
  }
  return boxes;
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), Math.max(min, max));

// Clicks, drags and drops on the canvas, stopped before the editor's own
// handlers (Craft's select, drag and text editing, the image drop) see them.
const stopped = [
  "pointerdown",
  "mousedown",
  "mouseup",
  "dblclick",
  "auxclick",
  "dragstart",
  "dragenter",
  "dragover",
  "drop",
] as const;

/** A thread's first words, for its pin's accessible name. */
function preview(thread: PageCommentThread) {
  const first = thread.comments[0];
  if (!first) return "";
  const text = commentText(
    first.body,
    new Map(first.mentions.map((entry) => [entry.id, entry.name])),
  ).replace(/\s+/g, " ");
  return text.length > 60 ? `${text.slice(0, 59)}…` : text;
}

/**
 * The comments over the canvas (PRD 83, part A): a pin per thread at the
 * breakpoint shown, the open thread's card beside its pin, and, in comment
 * mode, clicks that drop a new pin instead of selecting. In view mode (the
 * soft lock) the canvas takes no clicks at all.
 */
export function CommentsLayer({
  state,
  locked,
}: {
  state: CommentsState;
  locked: boolean;
}) {
  const overlay = useContext(OverlayContext);
  const { query, actions } = useEditor();
  const box = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const pins = useRef(new Map<string, HTMLElement>());
  const sheet = usePhone();
  const [removed, setRemoved] = useState<string[]>([]);
  const latest = useRef(state);
  latest.current = state;

  const shown = state.enabled
    ? shownThreads(state).filter(
        (thread) => thread.anchor.breakpoint === state.viewportId,
      )
    : [];
  const open = state.open;
  const draft = state.draft;

  /** The page frame on the canvas, and how far it's zoomed. */
  function frameOf() {
    const frame =
      overlay?.viewport.current?.querySelector<HTMLElement>(
        ".page-editor-frame",
      ) ?? null;
    if (!frame) return null;
    const rect = frame.getBoundingClientRect();
    const width = Number.parseFloat(frame.style.width) || rect.width;
    return { frame, rect, scale: rect.width / width || 1 };
  }

  /** Where an anchor is on screen, and whether its block is gone. */
  function pointOf(anchor: CommentAnchor) {
    const at = frameOf();
    if (!at) return null;
    const node = anchor.nodeId ? query.getNodes()[anchor.nodeId] : undefined;
    const dom = node?.dom;
    if (dom?.isConnected) {
      const rect = dom.getBoundingClientRect();
      if (rect.width || rect.height)
        return {
          x: rect.left + anchor.x * rect.width,
          y: rect.top + anchor.y * rect.height,
          removed: false,
        };
    }
    return {
      x: at.rect.left + anchor.pageX * at.scale,
      y: at.rect.top + anchor.pageY * at.scale,
      removed: !!anchor.nodeId && !node,
    };
  }

  /** The anchor for a click on the canvas, or null off the page. */
  function anchorAt(event: MouseEvent): CommentAnchor | null {
    const at = frameOf();
    if (!at) return null;
    const { rect, scale, frame } = at;
    const { clientX, clientY } = event;
    if (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    )
      return null;
    // The innermost block under the click; the page itself has no node.
    const owners = new Map<Element, string>();
    for (const [id, node] of Object.entries(query.getNodes()))
      if (node.dom && id !== ROOT_NODE) owners.set(node.dom, id);
    let element = event.target instanceof Element ? event.target : null;
    let nodeId: string | null = null;
    while (element && element !== frame) {
      const id = owners.get(element);
      if (id) {
        nodeId = id;
        break;
      }
      element = element.parentElement;
    }
    let x = 0.5;
    let y = 0.5;
    if (nodeId) {
      const block = query.getNodes()[nodeId]?.dom?.getBoundingClientRect();
      if (block?.width) x = clamp((clientX - block.left) / block.width, 0, 1);
      if (block?.height) y = clamp((clientY - block.top) / block.height, 0, 1);
    }
    return {
      nodeId,
      x,
      y,
      pageX: clamp((clientX - rect.left) / scale, 0, 10_000),
      pageY: clamp((clientY - rect.top) / scale, 0, 1_000_000),
      breakpoint: latest.current.viewportId,
    };
  }

  // Comment mode and view mode take the canvas's clicks.
  const taking = state.enabled && (state.mode || locked);
  // biome-ignore lint/correctness/useExhaustiveDependencies: anchorAt reads the editor and canvas when it's called
  useEffect(() => {
    const scroller = overlay?.viewport.current;
    if (!scroller || !taking) return;
    const stop = (event: Event) => {
      event.stopImmediatePropagation();
      // A drag is cancelled, and a dropped file isn't opened by the browser.
      if (event.type.startsWith("drag") || event.type === "drop")
        event.preventDefault();
    };
    const click = (event: MouseEvent) => {
      event.stopImmediatePropagation();
      event.preventDefault();
      const current = latest.current;
      if (!current.mode || event.button !== 0) return;
      // A new comment with text in it isn't swapped for a stray click.
      if (current.draft && current.draftDirty.current) {
        document
          .querySelector<HTMLElement>(
            '[data-comment-card] textarea[aria-label="Comment"]',
          )
          ?.focus();
        toast.info("Post or discard your comment first.", {
          id: "comment-draft",
        });
        return;
      }
      const anchor = anchorAt(event);
      if (!anchor || !current.canWrite) {
        current.openThread(null);
        return;
      }
      current.openThread(null);
      current.setDraft(anchor);
    };
    for (const name of stopped) scroller.addEventListener(name, stop, true);
    scroller.addEventListener("click", click, true);
    scroller.dataset.commenting = state.mode ? "on" : "view";
    return () => {
      for (const name of stopped)
        scroller.removeEventListener(name, stop, true);
      scroller.removeEventListener("click", click, true);
      delete scroller.dataset.commenting;
    };
  }, [overlay, taking, state.mode]);

  // Pins and the card follow their blocks as the canvas scrolls, zooms and
  // reflows, the way the selection outline does. Set up again only when
  // what's shown changes; the pins and card are read when it runs.
  const small = !state.mode;
  const layout = useRef({ shown, draft, open, sheet, small });
  layout.current = { shown, draft, open, sheet, small };
  const placed = [
    ...shown.map((thread) => thread.id),
    draft ? `draft:${draft.pageX}:${draft.pageY}` : "",
    open ? `open:${open.id}` : "",
    small ? "small" : "",
  ].join();
  // Something's on the canvas to keep in place, as edits reflow it.
  const anything = shown.length > 0 || !!draft || !!open;
  // biome-ignore lint/correctness/useExhaustiveDependencies: placed says when the pins or card changed; pointOf reads the canvas when it runs
  useLayoutEffect(() => {
    const container = box.current;
    const viewport = overlay?.viewport.current;
    if (!container || !viewport) return;
    let frame = 0;
    const run = () => {
      const { shown, draft, open, sheet, small } = layout.current;
      const origin = container.getBoundingClientRect();
      const chrome = chromeOver(container, origin);
      // On phones the open thread's sheet covers the canvas's lower part:
      // its own pin (or the new one) stays in sight above it.
      const covered = sheet && card.current?.getBoundingClientRect();
      const withSheet: Box[] = covered
        ? [
            ...chrome,
            {
              left: covered.left - origin.left,
              top: covered.top - origin.top,
              right: covered.right - origin.left,
              bottom: covered.bottom - origin.top,
            },
          ]
        : chrome;
      const gone: string[] = [];
      const points = new Map<string, { x: number; y: number }>();
      const anchors: [string, CommentAnchor][] = shown.map((thread) => [
        thread.id,
        thread.anchor,
      ]);
      if (draft) anchors.push(["draft", draft]);
      for (const [id, anchor] of anchors) {
        const point = pointOf(anchor);
        const pin = pins.current.get(id);
        if (!point) continue;
        if (point.removed) gone.push(id);
        // Whole, inside the canvas and clear of the toolbar: a pin under
        // it, or past an edge, is drawn beside it instead.
        const size = id !== "draft" && small ? pinSize.small : pinSize.large;
        const at = placePin(
          { x: point.x - origin.left, y: point.y - origin.top },
          size,
          origin,
          id === "draft" || id === open?.id ? withSheet : chrome,
        );
        points.set(id, at);
        if (!pin) continue;
        pin.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px)`;
        pin.style.visibility = at.hidden ? "hidden" : "visible";
        if (at.nudged) pin.dataset.nudged = "";
        else delete pin.dataset.nudged;
      }
      const target = draft ? points.get("draft") : open && points.get(open.id);
      const element = card.current;
      if (element && !sheet) {
        const { left, top } = placeCard(
          target ?? { x: origin.width, y: 0 },
          { width: element.offsetWidth, height: element.offsetHeight },
          origin,
          chrome,
        );
        element.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
      }
      const key = gone.join();
      setRemoved((before) => (before.join() === key ? before : gone));
    };
    const place = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(run);
    };
    // At once, so a card opens where it belongs.
    run();
    const observer = new ResizeObserver(place);
    observer.observe(viewport);
    if (card.current) observer.observe(card.current);
    viewport.addEventListener("scroll", place, { passive: true });
    window.addEventListener("resize", place);
    // Edits move blocks without scrolling or resizing anything watched.
    const timer = anything ? setInterval(place, 250) : 0;
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      viewport.removeEventListener("scroll", place);
      window.removeEventListener("resize", place);
      clearInterval(timer);
    };
  }, [overlay, placed, sheet, anything]);

  // Opening a thread from the list or a link scrolls its pin into the
  // middle of the canvas and selects its block, once the canvas is at the
  // thread's breakpoint.
  const reveal = state.reveal;
  // biome-ignore lint/correctness/useExhaustiveDependencies: pointOf reads the canvas when the timer fires
  useEffect(() => {
    if (!reveal) return;
    const thread = latest.current.threads.find(
      (entry) => entry.id === reveal.id,
    );
    const scroller = overlay?.viewport.current;
    if (!thread || !scroller) return;
    const timer = setTimeout(() => {
      const point = pointOf(thread.anchor);
      if (!point) return;
      const view = scroller.getBoundingClientRect();
      const still = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      scroller.scrollBy({
        left: point.x - (view.left + view.width / 2),
        top: point.y - (view.top + view.height / 2),
        behavior: still ? "auto" : "smooth",
      });
      const nodeId = thread.anchor.nodeId;
      if (nodeId && query.getNodes()[nodeId]) actions.selectNode(nodeId);
    }, 80);
    return () => clearTimeout(timer);
  }, [reveal, overlay, query, actions]);

  if (!state.enabled) return null;
  return (
    // Over the canvas's other chrome, so an open card is never under a
    // panel; the pins keep clear of that chrome rather than cover it.
    <div
      ref={box}
      className="pointer-events-none absolute inset-0 z-[15] overflow-hidden"
    >
      {shown.map((thread) => {
        const author = thread.comments[0]?.author;
        const active = thread.id === state.openId;
        const resolved = !!thread.resolvedAt;
        const replies = thread.comments.length - 1;
        // Viewers can't read threads off, so they're never marked unread.
        const unread = thread.unread && state.canWrite;
        const label = [
          `Comment by ${author?.name ?? "a deleted account"}`,
          preview(thread),
          replies > 0
            ? `${replies} ${replies === 1 ? "reply" : "replies"}`
            : "",
          unread ? "unread" : "",
          resolved ? "resolved" : "",
        ]
          .filter(Boolean)
          .join(", ");
        return (
          <div
            key={thread.id}
            ref={(element) => {
              if (element) pins.current.set(thread.id, element);
              else pins.current.delete(thread.id);
            }}
            className="group absolute top-0 left-0"
            style={{ visibility: "hidden" }}
          >
            <button
              type="button"
              aria-label={label}
              aria-expanded={active}
              data-comment-pin={thread.id}
              onClick={() => state.openThread(active ? null : thread)}
              className={cn(
                // Off its point (under the toolbar, or past an edge), its
                // corner no longer points.
                "pointer-events-auto absolute bottom-0 left-0 flex animate-in-pop items-center justify-center rounded-full rounded-bl-[3px] bg-(--fr-popover) group-data-nudged:rounded-bl-full shadow-popover outline-none transition-[transform,opacity] duration-150 hover:scale-110 focus-visible:ring-2 focus-visible:ring-tint",
                small ? "size-4.5 p-px opacity-90" : "size-7.5 p-[3px]",
                active && "scale-110 ring-2 ring-tint",
                resolved && !active && "opacity-60",
                thread.id.startsWith("pending-") && "opacity-70",
              )}
            >
              <Avatar
                name={author?.name ?? "?"}
                src={author?.image}
                size={small ? "xs" : "md"}
                className={cn(
                  small ? "size-4" : "size-6",
                  resolved && "grayscale",
                )}
              />
              {unread && (
                <span
                  aria-hidden
                  className={cn(
                    "absolute rounded-full bg-tint ring-2 ring-(--fr-popover)",
                    small
                      ? "-top-0.5 -right-0.5 size-2"
                      : "-top-0.5 -right-0.5 size-2.5",
                  )}
                />
              )}
            </button>
          </div>
        );
      })}
      {draft && (
        <div
          ref={(element) => {
            if (element) pins.current.set("draft", element);
            else pins.current.delete("draft");
          }}
          className="group absolute top-0 left-0"
          style={{ visibility: "hidden" }}
        >
          <span className="absolute bottom-0 left-0 flex size-7.5 animate-in-pop items-center justify-center rounded-full rounded-bl-[3px] bg-(--fr-popover) group-data-nudged:rounded-bl-full p-[3px] shadow-popover ring-2 ring-tint">
            <Avatar
              name={state.me?.name ?? "You"}
              src={state.me?.image}
              size="md"
              className="size-6"
            />
          </span>
        </div>
      )}
      <CommentsSheet state={state} />
      {draft ? (
        <DraftCard
          key={`${draft.pageX}:${draft.pageY}`}
          state={state}
          anchor={draft}
          sheet={sheet}
          cardRef={card}
        />
      ) : (
        open && (
          <ThreadCard
            key={open.id}
            state={state}
            thread={open}
            removed={removed.includes(open.id)}
            sheet={sheet}
            cardRef={card}
          />
        )
      )}
    </div>
  );
}
