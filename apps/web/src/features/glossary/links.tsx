/*
 * Term links across the site (PRD 96): the published terms the linker reads,
 * the link itself with its definition card, and the pieces pages use to
 * link mentions the same way on the server and in the browser.
 *
 * A public page comes with the terms it mentions (GlossaryTerms), not the
 * whole glossary; the editors, which follow every edit, read every
 * published term.
 *
 * The card opens on hover, on keyboard focus and on a tap (a second tap
 * follows the link), and closes with Esc. It's drawn in a portal with fixed
 * position, so nothing on the page moves, and it sits above or below the
 * line of the link the pointer is on, never over it, inside the viewport
 * even at 375px. It's only drawn in the browser, so the server's HTML and
 * the first render match.
 */
import {
  glossarySlugOf,
  glossaryTermPath,
  type LinkTerm,
  type PageTermPlan,
  type TermMatcher,
  type TermSegment,
  termMatcher,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  createContext,
  Fragment,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { analytics } from "../../lib/analytics";
import { termLink } from "./paths";
import { glossaryLinksOptions } from "./queries";
import "./links.css";

/* The linker's terms -------------------------------------------------- */

// One matcher per list of terms, shared by every block on the page.
const matchers = new WeakMap<readonly LinkTerm[], TermMatcher>();
function matcherFor(terms: readonly LinkTerm[]) {
  let matcher = matchers.get(terms);
  if (!matcher) {
    matcher = termMatcher(terms);
    matchers.set(terms, matcher);
  }
  return matcher;
}

/**
 * The terms the links below read: those the server sent with the page (the
 * ones it mentions or links, not the whole glossary), "all" in an editor,
 * where any edit can mention any term, or null for none (a translation,
 * until PRD 96 part B, and anything not inside a page).
 */
export type GivenTerms = readonly LinkTerm[] | "all" | null;
const TermsContext = createContext<GivenTerms>(null);

export function GlossaryTerms({
  terms,
  children,
}: {
  terms: GivenTerms | undefined;
  children: ReactNode;
}) {
  return (
    <TermsContext.Provider value={terms ?? null}>
      {children}
    </TermsContext.Provider>
  );
}

/** The terms ready to match; null until loaded, or when there are none. */
export function useTermMatcher(
  /** The page's terms, when the caller has them; else GlossaryTerms'. */
  terms?: GivenTerms,
): TermMatcher | null {
  const page = useContext(TermsContext);
  const given = terms === undefined ? page : terms;
  const all = useQuery({
    ...glossaryLinksOptions,
    enabled: given === "all",
  }).data?.terms;
  const used = given === "all" ? all : given;
  return used?.length ? matcherFor(used) : null;
}

/* The link and its card ----------------------------------------------- */

const OPEN_DELAY = 180;
const CLOSE_DELAY = 140;
const GAP = 8;
const EDGE = 8;

type Place = { left: number; top: number; width: number; below: boolean };
type Point = { x: number; y: number };

/** How far a point is from a box: 0 inside it. */
function distance(rect: DOMRect, point: Point) {
  const dx = Math.max(rect.left - point.x, 0, point.x - rect.right);
  const dy = Math.max(rect.top - point.y, 0, point.y - rect.bottom);
  return dx * dx + dy * dy;
}

/**
 * A link that wraps has a box per line. The card goes by the line the
 * pointer came to, or the first line for keyboard focus.
 */
function lineOf(link: HTMLElement, point: Point | null) {
  const rects = link.getClientRects();
  let index = -1;
  for (let i = 0; i < rects.length; i++) {
    const rect = rects[i] as DOMRect;
    if (rect.width === 0 && rect.height === 0) continue;
    if (
      index < 0 ||
      (point &&
        distance(rect, point) < distance(rects[index] as DOMRect, point))
    )
      index = i;
  }
  return index < 0
    ? { index: null, rect: link.getBoundingClientRect() }
    : { index, rect: rects[index] as DOMRect };
}

/** Where the card goes: under the link's line if it fits, else over it. */
function placeCard(link: DOMRect, card: { height: number }): Place {
  const viewport = {
    width: document.documentElement.clientWidth || window.innerWidth,
    height: window.innerHeight,
  };
  const width = Math.min(320, viewport.width - EDGE * 2);
  const left = Math.min(
    Math.max(link.left + link.width / 2 - width / 2, EDGE),
    viewport.width - width - EDGE,
  );
  const roomBelow = viewport.height - link.bottom - GAP - EDGE;
  const roomAbove = link.top - GAP - EDGE;
  const below = card.height <= roomBelow || roomBelow >= roomAbove;
  const top = below
    ? link.bottom + GAP
    : Math.max(link.top - GAP - card.height, EDGE);
  return { left, top, width, below };
}

/** Whether the text around the link is light: then the card is dark. */
function onDark(element: HTMLElement) {
  const match = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)/.exec(
    getComputedStyle(element).color,
  );
  if (!match) return false;
  const [r, g, b] = match.slice(1).map(Number) as [number, number, number];
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.6;
}

export function TermLink({
  term,
  children,
  editor = false,
  onSkip,
}: {
  term: LinkTerm;
  children: ReactNode;
  /**
   * On the editor's canvas: shown as the site will show it, but it doesn't
   * navigate, so selecting and inline editing work as before.
   */
  editor?: boolean;
  /** "Don't link this term here", on the canvas. */
  onSkip?: () => void;
}) {
  const id = useId();
  const linkRef = useRef<HTMLElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touched = useRef(false);
  // Where the pointer came to the link, and the line it picked once open.
  const pointer = useRef<Point | null>(null);
  const line = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<Place | null>(null);
  const [dark, setDark] = useState(false);

  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  const show = useCallback((delay = 0) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(true), delay);
  }, []);
  const hide = useCallback((delay = 0) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setOpen(false);
      setPlace(null);
      line.current = null;
    }, delay);
  }, []);
  // No timer outlives the link.
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  // Placed once drawn (its height depends on the definition), and again
  // when the page scrolls or resizes under it.
  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const link = linkRef.current;
      const card = cardRef.current;
      if (!link || !card) return;
      // The same line as it scrolls: the one picked when it opened.
      const rects = link.getClientRects();
      const kept = line.current === null ? undefined : rects[line.current];
      let rect = kept;
      if (!rect) {
        const picked = lineOf(link, pointer.current);
        line.current = picked.index;
        rect = picked.rect;
      }
      setPlace(placeCard(rect, { height: card.offsetHeight }));
    };
    if (linkRef.current) setDark(onDark(linkRef.current));
    update();
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") hide();
    };
    // A tap anywhere else closes it.
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        !linkRef.current?.contains(target) &&
        !cardRef.current?.contains(target)
      )
        hide();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open, hide]);

  const at = (event: React.PointerEvent) => {
    if (!open) pointer.current = { x: event.clientX, y: event.clientY };
  };
  const handlers = {
    onPointerEnter: (event: React.PointerEvent) => {
      at(event);
      if (event.pointerType === "mouse" || event.pointerType === "pen")
        show(OPEN_DELAY);
    },
    onPointerMove: at,
    onPointerLeave: (event: React.PointerEvent) => {
      if (event.pointerType === "mouse" || event.pointerType === "pen")
        hide(CLOSE_DELAY);
    },
    onPointerDown: (event: React.PointerEvent) => {
      at(event);
      touched.current = event.pointerType === "touch";
    },
    onFocus: (event: React.FocusEvent<HTMLElement>) => {
      // Keyboard focus, not the focus a click gives: by the first line.
      if (event.currentTarget.matches(":focus-visible")) {
        if (!open) pointer.current = null;
        show();
      }
    },
    onBlur: () => hide(CLOSE_DELAY),
    onKeyDown: (event: React.KeyboardEvent) => {
      if (event.key === "Escape" && open) {
        event.stopPropagation();
        hide();
      }
    },
  };

  const card =
    open && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={cardRef}
            id={id}
            role="tooltip"
            className="term-card"
            data-dark={dark || undefined}
            data-below={place ? place.below || undefined : undefined}
            style={
              place
                ? { left: place.left, top: place.top, width: place.width }
                : { left: -9999, top: 0, width: 320, visibility: "hidden" }
            }
            onPointerEnter={clear}
            onPointerLeave={(event) => {
              if (event.pointerType !== "touch") hide(CLOSE_DELAY);
            }}
          >
            <p className="term-card-kicker">Glossary</p>
            <p className="term-card-name">{term.name}</p>
            {term.aliases.length > 0 && (
              <p className="term-card-aka">
                Also called {term.aliases.join(", ")}
              </p>
            )}
            <p className="term-card-text">{term.shortDefinition}</p>
            {editor ? (
              onSkip && (
                <button
                  type="button"
                  className="term-card-action"
                  onClick={(event) => {
                    event.stopPropagation();
                    hide();
                    onSkip();
                  }}
                >
                  Don't link this term here
                </button>
              )
            ) : (
              <Link
                {...termLink(term.slug, term.language)}
                className="term-card-more"
                // The term link itself goes there for keyboards.
                tabIndex={-1}
                onClick={() => {
                  analytics.track("glossary_link_clicked", {
                    term: term.slug,
                    from: "card",
                  });
                  hide();
                }}
              >
                Read the full definition
                <span aria-hidden="true"> →</span>
              </Link>
            )}
          </div>,
          document.body,
        )
      : null;

  if (editor)
    return (
      <>
        <span
          ref={linkRef}
          className="term-link"
          data-term={term.slug}
          aria-describedby={open ? id : undefined}
          {...handlers}
        >
          {children}
        </span>
        {card}
      </>
    );
  return (
    <>
      <Link
        ref={(element) => {
          linkRef.current = element;
        }}
        // On a translated page, the term's translation (part B).
        {...termLink(term.slug, term.language)}
        className="term-link"
        data-term={term.slug}
        aria-describedby={open ? id : undefined}
        {...handlers}
        onClick={(event) => {
          // A tap shows the definition first; the next tap follows it.
          if (touched.current && !open) {
            event.preventDefault();
            show();
            return;
          }
          analytics.track("glossary_link_clicked", {
            term: term.slug,
            from: "link",
          });
          hide();
        }}
      >
        {children}
      </Link>
      {card}
    </>
  );
}

/* Pages: text blocks and Markdown ------------------------------------- */

/** A text's runs with each mention as a term link. */
export function TermSegments({
  segments,
  editor = false,
  onSkip,
}: {
  segments: readonly TermSegment[];
  editor?: boolean;
  onSkip?: (termId: string) => void;
}) {
  return (
    <>
      {segments.map((segment, index) =>
        typeof segment === "string" ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: runs of one text, in order
          <Fragment key={index}>{segment}</Fragment>
        ) : (
          <TermLink
            // biome-ignore lint/suspicious/noArrayIndexKey: runs of one text, in order
            key={index}
            term={segment.term}
            editor={editor}
            onSkip={onSkip ? () => onSkip(segment.term.id) : undefined}
          >
            {segment.text}
          </TermLink>
        ),
      )}
    </>
  );
}

/**
 * A site page's plan: which Text blocks link which mentions, and which terms
 * each Article links, decided once for the page in reading order.
 */
export type TermPlanValue = {
  plan: PageTermPlan;
  matcher: TermMatcher;
  /** On the canvas: stop linking a term on this page. */
  onSkip?: (termId: string) => void;
  editor: boolean;
};
export const TermPlanContext = createContext<TermPlanValue | null>(null);
export const useTermPlan = () => useContext(TermPlanContext);

/** How a Markdown body links terms (AnswerMarkdown's `termLinks`). */
export type MarkdownTermLinks = {
  matcher: TermMatcher;
  /** Link mentions automatically; off, only Term links get the card. */
  auto: boolean;
  /** Term ids not to link here. */
  skip?: readonly string[];
  /** The term whose page this is. */
  current?: string | null;
  /** Link only these (an Article block the page plan counted). */
  only?: readonly string[] | null;
  /** In an editor's preview: links don't navigate, and the card offers
   * "Don't link this term here". */
  onSkip?: (termId: string) => void;
};

/** Stable options for AnswerMarkdown, or undefined before terms load. */
export function useMarkdownTermLinks({
  terms,
  auto = true,
  skip,
  current = null,
  only = null,
  onSkip,
}: {
  /** The page's terms, when the caller has them (useTermMatcher). */
  terms?: GivenTerms;
  auto?: boolean;
  skip?: readonly string[];
  current?: string | null;
  only?: readonly string[] | null;
  /** Keep it stable (useCallback). */
  onSkip?: (termId: string) => void;
} = {}): MarkdownTermLinks | undefined {
  const matcher = useTermMatcher(terms);
  const skipKey = skip?.join(",") ?? "";
  const onlyKey = only ? only.join(",") : null;
  // The lists by value, so a new array with the same ids changes nothing.
  return useMemo(
    () =>
      matcher
        ? {
            matcher,
            auto,
            skip: skipKey ? skipKey.split(",") : [],
            current,
            only: onlyKey === null ? null : onlyKey.split(",").filter(Boolean),
            onSkip,
          }
        : undefined,
    [matcher, auto, skipKey, current, onlyKey, onSkip],
  );
}

export const MarkdownTermContext = createContext<MarkdownTermLinks | null>(
  null,
);

/**
 * A Markdown link to a term page: the term link with its card, when the
 * term is published. Anything else is the plain link it was.
 */
export function MarkdownTermLink({
  href,
  auto,
  children,
  fallback,
}: {
  href: string;
  /** The linker added it (a mention), rather than the writer. */
  auto: boolean;
  children: ReactNode;
  fallback: ReactNode;
}) {
  const options = useContext(MarkdownTermContext);
  const slug = glossarySlugOf(href);
  const term = slug ? options?.matcher.bySlug.get(slug) : undefined;
  if (!term || href !== glossaryTermPath(term.slug, term.language))
    return <>{fallback}</>;
  const onSkip = options?.onSkip;
  return (
    <TermLink
      term={term}
      editor={Boolean(onSkip)}
      onSkip={onSkip && auto ? () => onSkip(term.id) : undefined}
    >
      {children}
    </TermLink>
  );
}
