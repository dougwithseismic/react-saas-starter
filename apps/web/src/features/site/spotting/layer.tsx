/*
 * Feature spotting (PRD 106): with `?spot=1`, every feature running on
 * the page gets a thin outline and its name, which links to the
 * feature's page, and a small bar at the foot says how many there are,
 * lists them and turns it off. Nothing on the page moves: the outlines
 * are drawn over it, from the elements that carry `data-spot` (see
 * blocks.ts), and follow them as the page changes. Escape turns it off.
 *
 * On a phone the names would cover what they mark, so the outlines show
 * alone and the bar's list says what each is. With a dialog open, only
 * what's in it is marked. A feature the catalogue doesn't list as live
 * isn't marked at all.
 */
import { type FeatureSummary, featureHref, liveSummary } from "@repo/contracts";
import { X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { SiteLink } from "../kit/editable";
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

/**
 * The spots, kept up to date each frame (images load, menus open, the
 * header hides), re-rendering only when one has moved.
 */
function useSpots() {
  const [spots, setSpots] = useState<Spot[]>([]);
  useEffect(() => {
    const cache = new WeakMap<HTMLElement, boolean>();
    let last = "";
    let frame = 0;
    const tick = () => {
      const next = measure(cache);
      const sign = signature(next);
      if (sign !== last) {
        last = sign;
        setSpots(next);
      }
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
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
      <SiteLink
        href={featureHref(spot.feature)}
        className="spot-label"
        data-place={small ? (top ? "below" : "above") : "inside"}
        data-end={end || undefined}
      >
        {spot.feature.name}
        <span aria-hidden="true"> ↗</span>
      </SiteLink>
    </div>
  );
}

export default function SpotLayer({ onClose }: { onClose: () => void }) {
  const spots = useSpots();
  const [open, setOpen] = useState(false);
  const [flash, setFlash] = useState<HTMLElement | null>(null);
  const listId = useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  // Each feature once, in the page's order, with how many places it's in.
  const features = useMemo(() => {
    const seen = new Map<string, { feature: FeatureSummary; spots: Spot[] }>();
    for (const spot of spots) {
      const entry = seen.get(spot.feature.key);
      if (entry) entry.spots.push(spot);
      else seen.set(spot.feature.key, { feature: spot.feature, spots: [spot] });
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
      setOpen((wasOpen) => {
        if (!wasOpen) closeRef.current();
        return false;
      });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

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
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    element.scrollIntoView({
      block: "center",
      behavior: still ? "auto" : "smooth",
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
        {open && (
          <div id={listId} className="spot-list">
            <ul>
              {pageEditor && (
                <li>
                  <SiteLink
                    href={featureHref(pageEditor)}
                    className="spot-item-name"
                  >
                    {pageEditor.name}
                  </SiteLink>
                  <span className="spot-item-note">The whole page</span>
                </li>
              )}
              {features.map(({ feature, spots: places }) => (
                <li key={feature.key}>
                  <SiteLink
                    href={featureHref(feature)}
                    className="spot-item-name"
                  >
                    {feature.name}
                  </SiteLink>
                  <span className="spot-item-note">{feature.short}</span>
                  <button
                    type="button"
                    className="spot-item-show"
                    onClick={() => {
                      const first = places[0];
                      if (first) show(first.element);
                    }}
                  >
                    Show
                    {places.length > 1 ? ` (${places.length})` : ""}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="spot-bar-row">
          <p className="spot-count" role="status">
            <span className="spot-dot" aria-hidden="true" />
            <span>
              {count === 1 ? "1 feature" : `${count} features`}
              <span className="spot-count-where"> on this page</span>
            </span>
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
