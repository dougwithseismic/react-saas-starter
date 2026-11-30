/*
 * Containers whose children take turns (PRD 79): Tabs, an Accordion and a
 * Slideshow. Each holds Items, one per tab, question or slide, and an Item
 * holds any blocks. The container decides what an Item is (a tab panel, a
 * question and its answer, a slide) and passes it down in ItemsContext, so
 * one Item primitive serves all three and moving content between them keeps
 * it. Everything renders on the server in its first state (the first tab,
 * the first question open, the first slide), so nothing moves on hydration;
 * the slideshow is a scroll-snap strip that swipes before the script loads.
 * In the editor every answer is open, the tab and slide holding the
 * selection show, and nothing plays by itself.
 */
import {
  type Node,
  NodeProvider,
  type UserComponent,
  useEditor,
  useNode,
} from "@craftjs/core";
import {
  type accordionLooks,
  embedLimits,
  isItemContainer,
  type Motion,
  numberIn,
  type Styles,
  type tabLooks,
} from "@repo/contracts";
import { ChevronLeft, ChevronRight, Pause, Play, Plus } from "lucide-react";
import {
  type CSSProperties,
  createContext,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { EText, useBlockProp, useBlockRoot, useEditing } from "../kit/editable";
import { prefersReducedMotion } from "../kit/motion";
import { markBlock, PreviewMarks } from "../kit/preview-marks";
import { mergeRefs } from "../kit/refs";
import { cx, EmptyHint, textOf, useEmptyInEditor, useMotion } from "./layer";
import { useStyleClass } from "./style";
import "./interactive.css";

type ItemsState =
  | { kind: "tab"; ids: string[]; active: string | undefined }
  | {
      kind: "question";
      ids: string[];
      open: (id: string) => boolean;
      toggle: (id: string) => void;
    }
  | { kind: "slide"; ids: string[] };

/** What the Items inside a container are; null outside one. */
const ItemsContext = createContext<ItemsState | null>(null);

// Only Items go in a container, and an Item goes only in one.
const itemRules = {
  canMoveIn: (incoming: Node[]) =>
    incoming.every((node) => node.data.name === "Item"),
};

/** This container's Items, by node id, in order. */
function useItemIds() {
  return useNode((node) => ({ ids: node.data.nodes })).ids;
}

/**
 * In the editor, the Item of this container that holds the selection (the
 * Item itself or anything inside it), so its tab or slide can show.
 */
function useSelectedItem() {
  const { id } = useNode();
  return useEditor((state) => {
    if (!state.options.enabled) return { item: null };
    // Up from the selection to the layer whose parent is this container.
    let [at] = state.events.selected;
    while (at) {
      const parent: string | null | undefined = state.nodes[at]?.data.parent;
      if (parent === id) return { item: at };
      at = parent ?? undefined;
    }
    return { item: null };
  }).item;
}

const domId = (prefix: string, id: string) =>
  `lp-${prefix}-${id.replace(/[^\w-]/g, "")}`;

/* Tabs -------------------------------------------------------------- */

export type TabsProps = {
  /** What the tabs are, for screen readers ("Plans"); "Tabs" by default. */
  label?: string;
  look?: (typeof tabLooks)[number];
  style?: Styles;
  motion?: Motion;
  children?: ReactNode;
};

export const Tabs: UserComponent<TabsProps> = ({
  label,
  look,
  style,
  motion,
  children,
}) => {
  const connect = useBlockRoot<HTMLElement>();
  const ids = useItemIds();
  const selected = useSelectedItem();
  const [chosen, setChosen] = useState<string | null>(null);
  useEffect(() => {
    if (selected) setChosen(selected);
  }, [selected]);
  const active = chosen && ids.includes(chosen) ? chosen : ids[0];
  const className = useStyleClass(style);
  const move = useMotion(motion, "tabs");
  const tabs = useRef<(HTMLElement | null)[]>([]);
  const empty = useEmptyInEditor();

  // Arrow keys move along the tabs and show each (automatic activation).
  function onKeyDown(event: KeyboardEvent<HTMLElement>, index: number) {
    const last = ids.length - 1;
    const next =
      event.key === "ArrowRight"
        ? index === last
          ? 0
          : index + 1
        : event.key === "ArrowLeft"
          ? index === 0
            ? last
            : index - 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : -1;
    if (next < 0) return;
    event.preventDefault();
    setChosen(ids[next] ?? null);
    tabs.current[next]?.focus();
  }

  return (
    <div
      ref={mergeRefs(connect, move.ref)}
      className={cx("lp-tabs", className, move.className)}
      data-look={look === "line" ? "line" : "pills"}
      style={move.style}
      {...move.attributes}
    >
      {ids.length > 0 && (
        <div
          role="tablist"
          aria-label={textOf(label) || "Tabs"}
          className="lp-tablist"
        >
          {ids.map((id, index) => (
            <NodeProvider key={id} id={id}>
              <TabButton
                id={id}
                index={index}
                selected={id === active}
                tabRef={(element) => {
                  tabs.current[index] = element;
                }}
                onSelect={() => setChosen(id)}
                onKeyDown={(event) => onKeyDown(event, index)}
              />
            </NodeProvider>
          ))}
        </div>
      )}
      <ItemsContext.Provider value={{ kind: "tab", ids, active }}>
        {children}
      </ItemsContext.Provider>
      {empty && (
        <EmptyHint>
          No tabs yet. Select the tabs and add one in the panel.
        </EmptyHint>
      )}
    </div>
  );
};
Tabs.craft = {
  displayName: "Tabs",
  props: { label: "", look: "pills" },
  rules: itemRules,
};

/** One tab, inside its Item's NodeProvider so its label edits that Item. */
function TabButton({
  id,
  index,
  selected,
  tabRef,
  onSelect,
  onKeyDown,
}: {
  id: string;
  index: number;
  selected: boolean;
  tabRef: (element: HTMLElement | null) => void;
  onSelect: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
}) {
  const enabled = useEditing();
  const { connectors } = useEditor();
  const [label] = useBlockProp<string>("label");
  if (enabled)
    // In the editor a tab selects its Item (and so shows it); double-click
    // edits the label.
    return (
      <div
        ref={(element) => {
          if (!element) return;
          connectors.select(element, id);
          connectors.hover(element, id);
        }}
        role="tab"
        aria-selected={selected}
        tabIndex={-1}
        className="lp-tab"
      >
        <EText path="label" placeholder={`Tab ${index + 1}`} />
      </div>
    );
  return (
    <button
      ref={tabRef}
      type="button"
      role="tab"
      id={domId("tab", id)}
      aria-selected={selected}
      aria-controls={domId("panel", id)}
      tabIndex={selected ? 0 : -1}
      className="lp-tab"
      onClick={onSelect}
      onKeyDown={onKeyDown}
    >
      {textOf(label) || `Tab ${index + 1}`}
    </button>
  );
}

/* Accordion --------------------------------------------------------- */

export type AccordionProps = {
  look?: (typeof accordionLooks)[number];
  /** More than one answer may be open at once. */
  multiple?: boolean;
  /** The first answer starts open. */
  first?: boolean;
  style?: Styles;
  motion?: Motion;
  children?: ReactNode;
};

export const Accordion: UserComponent<AccordionProps> = ({
  look,
  multiple = false,
  first = true,
  style,
  motion,
  children,
}) => {
  const connect = useBlockRoot<HTMLElement>();
  const enabled = useEditing();
  const ids = useItemIds();
  const className = useStyleClass(style);
  const move = useMotion(motion, "accordion");
  const empty = useEmptyInEditor();
  // null until the visitor opens or closes one: the first answer's state
  // then follows the setting, so the server's HTML and the first render match.
  const [opened, setOpened] = useState<string[] | null>(null);
  const initial = first && ids[0] ? [ids[0]] : [];
  const current = opened ?? initial;
  const open = (id: string) => enabled || current.includes(id);
  const toggle = (id: string) =>
    setOpened((before) => {
      const list = before ?? initial;
      if (list.includes(id)) return list.filter((other) => other !== id);
      return multiple ? [...list, id] : [id];
    });
  return (
    <div
      ref={mergeRefs(connect, move.ref)}
      className={cx("lp-accordion", className, move.className)}
      data-look={look === "lines" ? "lines" : "cards"}
      style={move.style}
      {...move.attributes}
    >
      <ItemsContext.Provider value={{ kind: "question", ids, open, toggle }}>
        {children}
      </ItemsContext.Provider>
      {empty && (
        <EmptyHint>
          No questions yet. Select the accordion and add one in the panel.
        </EmptyHint>
      )}
    </div>
  );
};
Accordion.craft = {
  displayName: "Accordion",
  props: { look: "cards", multiple: false, first: true },
  rules: itemRules,
};

/* Slideshow --------------------------------------------------------- */

export type SlideshowProps = {
  /** What the slideshow is, for screen readers ("Customer photos"). */
  label?: string;
  /** Slides in view at once on desktop; tablets show up to two, phones one. */
  perView?: number;
  autoplay?: boolean;
  /** Seconds per slide when it plays by itself. */
  interval?: number;
  /** After the last slide, the arrows and autoplay go back to the first. */
  loop?: boolean;
  arrows?: boolean;
  dots?: boolean;
  style?: Styles;
  motion?: Motion;
  children?: ReactNode;
};

export const Slideshow: UserComponent<SlideshowProps> = ({
  label = "",
  perView,
  autoplay = false,
  interval,
  loop = true,
  arrows = true,
  dots = true,
  style,
  motion,
  children,
}) => {
  const connect = useBlockRoot<HTMLElement>();
  const enabled = useEditing();
  const ids = useItemIds();
  const selected = useSelectedItem();
  const className = useStyleClass(style);
  const move = useMotion(motion, "slideshow");
  const empty = useEmptyInEditor();
  const count = ids.length;
  const desktop = Math.round(numberIn(perView, embedLimits.perView, 1));
  const seconds = Math.round(numberIn(interval, embedLimits.interval, 5));
  const track = useRef<HTMLDivElement | null>(null);
  const root = useRef<HTMLElement | null>(null);
  // Where the strip is (the first slide in view) and how many places it
  // stops at, measured once it's on screen; until then, desktop's.
  const [index, setIndex] = useState(0);
  const [stops, setStops] = useState(Math.max(1, count - desktop + 1));
  const [paused, setPaused] = useState(false);
  const [held, setHeld] = useState({ hover: false, focus: false });
  const [visible, setVisible] = useState(false);
  const [still, setStill] = useState(false);

  const slides = useCallback(
    () =>
      Array.from(
        track.current?.querySelectorAll<HTMLElement>(":scope > .lp-slide") ??
          [],
      ),
    [],
  );

  const measure = useCallback(() => {
    const strip = track.current;
    const list = slides();
    if (!strip || list.length === 0) return;
    const step =
      list.length > 1
        ? (list[1]?.offsetLeft ?? 0) - (list[0]?.offsetLeft ?? 0)
        : strip.clientWidth;
    const inView =
      step > 0 ? Math.max(1, Math.round(strip.clientWidth / step)) : 1;
    setStops(Math.max(1, list.length - inView + 1));
    // The slide nearest the strip's left edge.
    let nearest = 0;
    let best = Number.POSITIVE_INFINITY;
    list.forEach((slide, at) => {
      const distance = Math.abs(slide.offsetLeft - strip.scrollLeft);
      if (distance < best) {
        best = distance;
        nearest = at;
      }
    });
    setIndex(Math.min(nearest, list.length - inView));
  }, [slides]);

  const goTo = useCallback(
    (to: number) => {
      const strip = track.current;
      const slide = slides()[to];
      if (!strip || !slide) return;
      strip.scrollTo({
        left: slide.offsetLeft,
        behavior: prefersReducedMotion() ? "auto" : "smooth",
      });
    },
    [slides],
  );
  const last = stops - 1;
  const next = () => (index >= last ? loop && goTo(0) : goTo(index + 1));
  const previous = () => (index <= 0 ? loop && goTo(last) : goTo(index - 1));

  // The position follows the strip, however it moved (arrows, swipe, keys).
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measure when the slides change
  useEffect(() => {
    const strip = track.current;
    if (!strip) return;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    measure();
    strip.addEventListener("scroll", onScroll, { passive: true });
    const resize = new ResizeObserver(onScroll);
    resize.observe(strip);
    return () => {
      cancelAnimationFrame(frame);
      strip.removeEventListener("scroll", onScroll);
      resize.disconnect();
    };
  }, [measure, count]);

  // In the editor, the slide holding the selection scrolls into view.
  useEffect(() => {
    if (!enabled || !selected) return;
    const at = ids.indexOf(selected);
    if (at >= 0) goTo(Math.min(at, Math.max(0, stops - 1)));
  }, [enabled, selected, ids, goTo, stops]);

  // Where the strip is, for the drag below without restarting it: a drag
  // scrolls the strip, which moves the index, and restarting mid-drag
  // would drop the drag (and leave it marked as dragging).
  const indexNow = useRef(index);
  useEffect(() => {
    indexNow.current = index;
  }, [index]);

  // A mouse drags the strip; touch and trackpads scroll it natively.
  useEffect(() => {
    const strip = track.current;
    if (!strip || enabled) return;
    let start: { x: number; left: number; at: number } | null = null;
    let dragged = false;
    const down = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || event.button !== 0) return;
      if ((event.target as Element).closest("a, button, input, iframe")) return;
      start = {
        x: event.clientX,
        left: strip.scrollLeft,
        at: indexNow.current,
      };
      dragged = false;
    };
    const moveTo = (event: PointerEvent) => {
      if (!start) return;
      const dx = event.clientX - start.x;
      if (!dragged && Math.abs(dx) < 4) return;
      if (!dragged) {
        dragged = true;
        strip.setPointerCapture(event.pointerId);
        strip.dataset.dragging = "";
      }
      strip.scrollLeft = start.left - dx;
    };
    const up = (event: PointerEvent) => {
      if (!start) return;
      const from = start;
      start = null;
      if (!dragged) return;
      delete strip.dataset.dragging;
      if (strip.hasPointerCapture(event.pointerId))
        strip.releasePointerCapture(event.pointerId);
      const dx = event.clientX - from.x;
      const reach = Math.max(0, slides().length - 1);
      goTo(
        dx < -40
          ? Math.min(from.at + 1, reach)
          : dx > 40
            ? Math.max(from.at - 1, 0)
            : from.at,
      );
    };
    // A drag isn't a click on whatever it started over.
    const click = (event: MouseEvent) => {
      if (!dragged) return;
      dragged = false;
      event.preventDefault();
      event.stopPropagation();
    };
    const noGhost = (event: DragEvent) => event.preventDefault();
    strip.addEventListener("pointerdown", down);
    strip.addEventListener("pointermove", moveTo);
    strip.addEventListener("pointerup", up);
    strip.addEventListener("pointercancel", up);
    strip.addEventListener("click", click, true);
    strip.addEventListener("dragstart", noGhost);
    return () => {
      strip.removeEventListener("pointerdown", down);
      strip.removeEventListener("pointermove", moveTo);
      strip.removeEventListener("pointerup", up);
      strip.removeEventListener("pointercancel", up);
      strip.removeEventListener("click", click, true);
      strip.removeEventListener("dragstart", noGhost);
    };
  }, [enabled, slides, goTo]);

  // Autoplay never starts for someone who asked for reduced motion.
  useEffect(() => {
    if (enabled || !autoplay) return;
    setStill(prefersReducedMotion());
  }, [enabled, autoplay]);
  // It waits while the slideshow is off screen or the tab hidden, which is
  // watched only while it may play.
  useEffect(() => {
    if (enabled || !autoplay || still) return;
    const element = root.current;
    if (!element) return;
    const io = new IntersectionObserver(([entry]) =>
      setVisible(Boolean(entry?.isIntersecting) && !document.hidden),
    );
    io.observe(element);
    const onVisibility = () =>
      setVisible(
        !document.hidden &&
          element.getBoundingClientRect().bottom > 0 &&
          element.getBoundingClientRect().top < window.innerHeight,
      );
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [enabled, autoplay, still]);
  const stopped = paused || still;
  const playing =
    autoplay &&
    !enabled &&
    !stopped &&
    visible &&
    !held.hover &&
    !held.focus &&
    stops > 1;
  // biome-ignore lint/correctness/useExhaustiveDependencies: each slide gets its full time
  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(next, seconds * 1000);
    return () => window.clearTimeout(timer);
  }, [playing, index, seconds]);

  const vars = {
    ...move.style,
    "--pv-desktop": desktop,
    "--pv-tablet": Math.min(desktop, 2),
    // A phone shows one, and a peek of the next when the desktop shows more.
    "--pv-phone": desktop > 1 ? 1.15 : 1,
  } as CSSProperties;
  const name = textOf(label) || "Slideshow";
  const atStart = !loop && index <= 0;
  const atEnd = !loop && index >= last;
  // The same ref and Items from render to render: the strip re-renders as
  // it moves, and a new ref would detach and re-attach the root each time.
  const sectionRef = useMemo(
    () => mergeRefs(connect, move.ref, root),
    [connect, move.ref],
  );
  const items = useMemo<ItemsState>(() => ({ kind: "slide", ids }), [ids]);
  // Hover and focus hold autoplay, so they're followed only when it's on.
  const hold = (key: keyof typeof held, on: boolean) => {
    if (autoplay && !enabled)
      setHeld((before) =>
        before[key] === on ? before : { ...before, [key]: on },
      );
  };
  return (
    <section
      ref={sectionRef}
      className={cx("lp-slideshow", className, move.className)}
      aria-roledescription="carousel"
      aria-label={name}
      style={vars}
      onPointerEnter={() => hold("hover", true)}
      onPointerLeave={() => hold("hover", false)}
      onFocus={() => hold("focus", true)}
      onBlur={(event) => {
        if (
          !event.currentTarget.contains(event.relatedTarget as Element | null)
        )
          hold("focus", false);
      }}
      {...move.attributes}
    >
      {autoplay && !enabled && count > 1 && (
        <button
          type="button"
          className="lp-slides-play"
          aria-label={stopped ? "Play slideshow" : "Pause slideshow"}
          onClick={() => {
            if (still) {
              setStill(false);
              setPaused(false);
            } else setPaused(!paused);
          }}
        >
          {stopped ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
        </button>
      )}
      <div className="lp-slides-viewport">
        <div
          ref={track}
          className="lp-slides-track"
          aria-live={playing ? "off" : "polite"}
          // The strip scrolls, so the keyboard can reach it.
          tabIndex={enabled ? undefined : 0}
        >
          <ItemsContext.Provider value={items}>
            {children}
          </ItemsContext.Provider>
          {empty && (
            <EmptyHint>
              No slides yet. Select the slideshow and add one in the panel.
            </EmptyHint>
          )}
        </div>
        {arrows && stops > 1 && (
          <>
            <button
              type="button"
              className="lp-slides-arrow"
              data-side="previous"
              aria-label="Previous slide"
              aria-disabled={atStart || undefined}
              onClick={previous}
            >
              <ChevronLeft aria-hidden="true" />
            </button>
            <button
              type="button"
              className="lp-slides-arrow"
              data-side="next"
              aria-label="Next slide"
              aria-disabled={atEnd || undefined}
              onClick={next}
            >
              <ChevronRight aria-hidden="true" />
            </button>
          </>
        )}
      </div>
      {dots && stops > 1 && (
        <div className="lp-slides-dots">
          {Array.from({ length: stops }, (_, at) => (
            <button
              // biome-ignore lint/suspicious/noArrayIndexKey: a dot is its position
              key={at}
              type="button"
              className="lp-slides-dot"
              aria-label={`Go to slide ${at + 1}`}
              aria-current={at === index || undefined}
              onClick={() => goTo(at)}
            />
          ))}
        </div>
      )}
    </section>
  );
};
Slideshow.craft = {
  displayName: "Slideshow",
  props: {
    perView: 1,
    autoplay: false,
    interval: 5,
    loop: true,
    arrows: true,
    dots: true,
  },
  rules: itemRules,
};

/* Item -------------------------------------------------------------- */

export type ItemProps = {
  /** The tab's or question's words; a slide's name in Layers. */
  label?: string;
  style?: Styles;
  children?: ReactNode;
};

export const Item: UserComponent<ItemProps> = ({ style, children }) => {
  const items = useContext(ItemsContext);
  const {
    id,
    connectors: { connect },
  } = useNode();
  const enabled = useEditing();
  const marks = useContext(PreviewMarks);
  const empty = useEmptyInEditor();
  const className = useStyleClass(style);
  const ref = (element: HTMLElement | null) => {
    if (!element) return;
    if (enabled) connect(element);
    else markBlock(element, id, marks);
  };
  // What's inside an Item isn't an Item of this container.
  const content = (
    <ItemsContext.Provider value={null}>
      {children}
      {empty && (
        <EmptyHint>
          Empty {empty}. Drag blocks here, or select it and click a block in
          Insert.
        </EmptyHint>
      )}
    </ItemsContext.Provider>
  );
  if (items?.kind === "tab") {
    const shown = id === items.active;
    return (
      <div
        ref={ref}
        role="tabpanel"
        id={domId("panel", id)}
        aria-labelledby={enabled ? undefined : domId("tab", id)}
        // A panel takes focus when its content has none (WAI-ARIA tabs).
        tabIndex={enabled ? undefined : 0}
        hidden={!shown}
        className={cx("lp-item", "lp-tabpanel", className)}
        data-block="item"
      >
        {content}
      </div>
    );
  }
  if (items?.kind === "slide") {
    const at = items.ids.indexOf(id);
    return (
      // biome-ignore lint/a11y/useSemanticElements: a carousel's slide is a group (WAI-ARIA carousel pattern), not a form fieldset
      <div
        ref={ref}
        role="group"
        aria-roledescription="slide"
        aria-label={`${at + 1} of ${items.ids.length}`}
        className={cx("lp-item", "lp-slide", className)}
        data-block="item"
      >
        {content}
      </div>
    );
  }
  if (items?.kind === "question")
    return (
      <Question
        id={id}
        open={items.open(id)}
        // A page with many questions would be all landmarks; past six the
        // answers are plain groups (WAI-ARIA accordion pattern).
        region={items.ids.length <= 6}
        onToggle={() => items.toggle(id)}
        itemRef={ref}
        className={className}
      >
        {content}
      </Question>
    );
  return (
    <div ref={ref} className={cx("lp-item", className)} data-block="item">
      {content}
    </div>
  );
};
Item.craft = {
  displayName: "Item",
  props: { label: "" },
  rules: {
    canDrop: (target: Node) => isItemContainer(target.data.name),
  },
};

function Question({
  id,
  open,
  region,
  onToggle,
  itemRef,
  className,
  children,
}: {
  id: string;
  open: boolean;
  region: boolean;
  onToggle: () => void;
  itemRef: (element: HTMLElement | null) => void;
  className?: string;
  children: ReactNode;
}) {
  const enabled = useEditing();
  const [label] = useBlockProp<string>("label");
  const icon = (
    <span className="lp-acc-icon" aria-hidden="true">
      <Plus className="lp-acc-plus" />
    </span>
  );
  return (
    <div
      ref={itemRef}
      className="lp-acc-item"
      data-open={open || undefined}
      data-block="item"
    >
      <h3 className="lp-acc-heading">
        {enabled ? (
          // In the editor the question is text to edit, not a button; a
          // heading holds phrasing content only, so it's a span.
          <span className="lp-acc-question">
            <EText
              path="label"
              placeholder="Question"
              className="lp-acc-label"
            />
            {icon}
          </span>
        ) : (
          <button
            type="button"
            id={domId("question", id)}
            className="lp-acc-question"
            aria-expanded={open}
            aria-controls={domId("answer", id)}
            onClick={onToggle}
          >
            <span className="lp-acc-label">{textOf(label) || "Question"}</span>
            {icon}
          </button>
        )}
      </h3>
      <div
        id={domId("answer", id)}
        {...(region && !enabled
          ? { role: "region", "aria-labelledby": domId("question", id) }
          : {})}
        className="lp-acc-panel"
        data-open={open || undefined}
        // Closed, it can't be reached, and the lightbox leaves its images
        // out; it still draws while it closes.
        inert={!open}
      >
        <div className="lp-acc-clip">
          <div className={cx("lp-item", "lp-acc-answer", className)}>
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
