/*
 * Feature spotting (PRD 106): with `?spot=1`, every feature running on
 * the page gets a thin outline and its name, which links to the
 * feature's page, and a small bar at the foot says how many there are,
 * lists them and turns it off. Nothing on the page moves: the outlines
 * are drawn over it, from the elements that carry `data-spot` (see
 * blocks.ts), and follow them as the page changes. Escape turns it off,
 * and focus goes back to the switch that turned it on.
 *
 * On a phone the names would cover what they mark, so the outlines show
 * alone and the bar's list says what each is. With a dialog open, only
 * what's in it is marked. A feature the catalogue doesn't list as live
 * isn't marked at all.
 */
import { type FeatureSummary, featureHref, liveSummary } from "@repo/contracts";
import { X } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { PageLink } from "../kit/editable";
import { prefersReducedMotion } from "../kit/motion";
import "./layer.css";

type Spot = {
  feature: FeatureSummary;
  element: HTMLElement;
  x: number;
  y: number;
  width: number;
  height: number;
  /** In a fixed or sticky part (the header, an overlay): drawn on the screen. */
  pinned: boolean;
  /**
   * A fixed part out of sight (the header hidden as the page scrolls, or
   * under a bar) isn't outlined, but the list and the count keep it.
   */
  hidden: boolean;
};

/** Every page is made in the page editor: the list says so first. */
const pageEditor = liveSummary("page-editor");

function isPinned(element: HTMLElement) {
  for (
    let node: HTMLElement | null = element;
    node;
    node = node.parentElement
  ) {
    const { position } = getComputedStyle(node);
    if (position === "fixed" || position === "sticky") return true;
  }
  return false;
}

function onTop(element: HTMLElement, rect: DOMRect) {
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight)
    return false;
  const top = document.elementFromPoint(x, y);
  return !top || element.contains(top) || !!top.closest(".spot-root");
}

/**
 * The parts that say what they show: `data-spot`, and the section a
 * "Built with" mark sits under (a shop's grid, the course's call-out).
 */
function marked(scope: ParentNode): [HTMLElement, string | undefined][] {
  const parts: [HTMLElement, string | undefined][] = [];
  for (const element of scope.querySelectorAll<HTMLElement>("[data-spot]"))
    parts.push([element, element.dataset.spot]);
  for (const band of scope.querySelectorAll<HTMLElement>(
    ".site-built-with-band",
  )) {
    const above = band.previousElementSibling;
    const key =
      band.querySelector<HTMLElement>("[data-built-with]")?.dataset.builtWith;
    if (above instanceof HTMLElement && !above.dataset.spot)
      parts.push([above, key]);
  }
  return parts;
}

/** What's on the page now: what's fixed in view, then the page top down. */
function measure(pinnedCache: WeakMap<HTMLElement, boolean>): Spot[] {
  // With a dialog open, the page behind it isn't what they're looking at.
  const dialog = document.querySelector<HTMLElement>('[aria-modal="true"]');
  const spots: Spot[] = [];
  for (const [element, key] of marked(dialog ?? document)) {
    const feature = liveSummary(key);
    if (!feature || element.closest("[inert]")) continue;
    // A part inside another of the same feature is marked once.
    if (element.parentElement?.closest(`[data-spot="${key}"]`)) continue;
    const rect = element.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8) continue;
    let pinned = pinnedCache.get(element);
    if (pinned === undefined) {
      pinned = isPinned(element);
      pinnedCache.set(element, pinned);
    }
    spots.push({
      feature,
      element,
      x: rect.left + (pinned ? 0 : window.scrollX),
      y: rect.top + (pinned ? 0 : window.scrollY),
      width: rect.width,
      height: rect.height,
      pinned,
      hidden: pinned && !onTop(element, rect),
    });
  }
  // The fixed parts, always in view, come first; then the page, top down.
  return spots.sort(
    (a, b) => Number(b.pinned) - Number(a.pinned) || a.y - b.y || a.x - b.x,
  );
}

const signature = (spots: Spot[]) =>
  spots
    .map(
      (spot) =>
        `${spot.feature.key}:${Math.round(spot.x)},${Math.round(spot.y)},${Math.round(spot.width)},${Math.round(spot.height)}${spot.hidden ? "h" : ""}`,
    )
    .join("|");

/** What the layer changes itself, which never moves a spot. */
const ours = (node: Node) =>
  !!(node instanceof Element ? node : node.parentElement)?.closest(
    ".spot-root",
  );

/**
 * The spots, measured again when something may have moved them: a scroll
 * or a resize, a size that changed (an image loaded), the page's markup
 * or a part's look (a menu opened, the header hid), at most once a frame;
 * re-rendering only when one has moved.
 */
function useSpots() {
  const [spots, setSpots] = useState<Spot[]>([]);
  useEffect(() => {
    const cache = new WeakMap<HTMLElement, boolean>();
    let last = "";
    let frame = 0;
    const update = () => {
      frame = 0;
      const next = measure(cache);
      const sign = signature(next);
      if (sign === last) return;
      last = sign;
      setSpots(next);
    };
    const soon = () => {
      frame ||= requestAnimationFrame(update);
    };
    update();
    const events = ["transitionend", "animationend", "load"] as const;
    window.addEventListener("scroll", soon, { passive: true });
    window.addEventListener("resize", soon);
    for (const name of events) document.addEventListener(name, soon, true);
    const sizes = new ResizeObserver(soon);
    sizes.observe(document.body);
    const changes = new MutationObserver((records) => {
      if (records.some((record) => !ours(record.target))) soon();
    });
    changes.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: [
        "class",
        "style",
        "hidden",
        "open",
        "inert",
        "aria-expanded",
        "aria-modal",
        "data-state",
      ],
    });
    return () => {
      window.removeEventListener("scroll", soon);
      window.removeEventListener("resize", soon);
      for (const name of events) document.removeEventListener(name, soon, true);
      sizes.disconnect();
      changes.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);
  return spots;
}

function Outline({ spot, flash }: { spot: Spot; flash: boolean }) {
  // The name sits inside the outline's corner, or beside a small part.
  const small = spot.height < 56 || spot.width < 160;
  const top = spot.y < 32;
  // Near the right edge, the name sits at the outline's right.
  const end = spot.x + Math.min(spot.width, 240) > window.innerWidth - 16;
  return (
    <div
      className="spot-box"
      data-flash={flash || undefined}
      style={{
        transform: `translate(${spot.x}px, ${spot.y}px)`,
        width: spot.width,
        height: spot.height,
      }}
    >
      <PageLink
        href={featureHref(spot.feature)}
        className="spot-label"
        data-place={small ? (top ? "below" : "above") : "inside"}
        data-end={end || undefined}
      >
        {spot.feature.name}
        <span aria-hidden="true"> ↗</span>
      </PageLink>
    </div>
  );
}

export default function SpotLayer({ onClose }: { onClose: () => void }) {
  const spots = useSpots();
  const [open, setOpen] = useState(false);
  // The count's live region is there, empty, before it says anything, so a
  // screen reader hears it as spotting starts.
  const [said, setSaid] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSaid(true), 150);
    return () => window.clearTimeout(timer);
  }, []);
  const [flash, setFlash] = useState<HTMLElement | null>(null);
  const listId = useId();

  // Each feature once, in the page's order: its first place and how many
  // places it's in.
  const features = useMemo(() => {
    const seen = new Map<
      string,
      { feature: FeatureSummary; element: HTMLElement; count: number }
    >();
    for (const { feature, element } of spots) {
      const entry = seen.get(feature.key);
      if (entry) entry.count++;
      else seen.set(feature.key, { feature, element, count: 1 });
    }
    return [...seen.values()];
  }, [spots]);
  const count = features.length + (pageEditor ? 1 : 0);

  // Escape closes the list, then turns spotting off; a dialog's own
  // Escape comes first.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if ((event.target as Element | null)?.closest?.('[role="dialog"]'))
        return;
      if (document.querySelector('[aria-modal="true"]')) return;
      if (open) setOpen(false);
      else onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  // Room under the footer, so the bar never covers the page's end.
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.spotting = "";
    return () => {
      delete root.dataset.spotting;
    };
  }, []);

  useEffect(() => {
    if (!flash) return;
    const timer = window.setTimeout(() => setFlash(null), 1600);
    return () => window.clearTimeout(timer);
  }, [flash]);

  function show(element: HTMLElement) {
    element.scrollIntoView({
      block: "center",
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
    setFlash(element);
    // On a phone the sheet would cover it.
    if (window.matchMedia("(max-width: 767.98px)").matches) setOpen(false);
  }

  const outlines = (pinned: boolean) =>
    spots
      .filter((spot) => spot.pinned === pinned && !spot.hidden)
      .map((spot, index) => (
        <Outline
          // biome-ignore lint/suspicious/noArrayIndexKey: spots are positional
          key={`${spot.feature.key}-${index}`}
          spot={spot}
          flash={flash === spot.element}
        />
      ));

  return createPortal(
    <div className="site spot-root">
      <div className="spot-layer" data-layer="page">
        {outlines(false)}
      </div>
      <div className="spot-layer" data-layer="screen">
        {outlines(true)}
      </div>
      <section className="spot-bar" aria-label="Feature spotting">
        {/* Hidden rather than absent, so the list button names it. */}
        <div id={listId} className="spot-list" hidden={!open}>
          <ul>
            {pageEditor && (
              <li>
                <PageLink
                  href={featureHref(pageEditor)}
                  className="spot-item-name"
                >
                  {pageEditor.name}
                </PageLink>
                <span className="spot-item-note">The whole page</span>
              </li>
            )}
            {features.map(({ feature, element, count: places }) => (
              <li key={feature.key}>
                <PageLink
                  href={featureHref(feature)}
                  className="spot-item-name"
                >
                  {feature.name}
                </PageLink>
                <span className="spot-item-note">{feature.short}</span>
                <button
                  type="button"
                  className="spot-item-show"
                  onClick={() => show(element)}
                >
                  Show
                  {places > 1 ? ` (${places})` : ""}
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className="spot-bar-row">
          <p className="spot-count" role="status">
            <span className="spot-dot" aria-hidden="true" />
            {said && (
              <span>
                {count === 1 ? "1 feature" : `${count} features`}
                <span className="spot-count-where"> on this page</span>
              </span>
            )}
          </p>
          <button
            type="button"
            className="spot-button"
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => setOpen((was) => !was)}
          >
            {open ? "Hide the list" : "List them"}
          </button>
          <button type="button" className="spot-button" onClick={onClose}>
            <X aria-hidden="true" size={16} />
            Turn off
          </button>
        </div>
      </section>
    </div>,
    document.body,
  );
}
