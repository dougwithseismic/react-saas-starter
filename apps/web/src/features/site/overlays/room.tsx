/*
 * The room a top banner that makes room takes (PRD 88), kept from the
 * server's first paint so the page doesn't jump when it arrives. The
 * server draws the banner in the page's flow, unseen and out of reach,
 * above the header: its height is the room. A line of script right after
 * it reads this browser's storage before the first paint: a banner not due
 * this visit (seen, or answered) takes no room, and the fixed header moves
 * below one that is. The runtime opens the banner with the page, over its
 * room, and gives the room back as it closes, or when it won't show it.
 */
import { Editor, Frame } from "@craftjs/core";
import {
  type NavMode,
  overlayPushesPage,
  type SiteOverlay,
  withoutSitePartBlocks,
} from "@repo/contracts";
import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { SiteContext } from "../kit/editable";
import { upgradeContent } from "../primitives";
import { resolver } from "../resolver";
import { due } from "./seen";
import { type OverlayFrameProps, OverlayShell } from "./shell";
import "./overlays.css";

/**
 * The overlay a page keeps a room for: set to show on it by itself, and
 * a top banner that makes room. Not one for some countries: the visitor's
 * country is known only once the page is up.
 */
export function overlayRoomOn(overlays: SiteOverlay[]) {
  return (
    overlays.find(
      (overlay) =>
        overlay.targeted &&
        overlayPushesPage(overlay.settings) &&
        overlay.settings.triggers.countries.length === 0,
    ) ?? null
  );
}

/* Whether the room is still held: the runtime gives it back. ------------ */

const released = new Set<string>();
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
/** It takes no room any more: it closed, or won't show on this page. */
export function releaseBannerRoom(id: string) {
  if (released.has(id)) return;
  released.add(id);
  for (const listener of listeners) listener();
}
/** Whether the page holds a room for it now, so it needs no other. */
export const bannerRoomHeld = (id: string) =>
  !released.has(id) &&
  !!document.querySelector(
    `[data-overlay-room="${CSS.escape(id)}"]:not([hidden])`,
  );

/* Before the first paint ----------------------------------------------- */

/**
 * Whether this browser shows it on this visit (the rule in seen.ts), run
 * in the server's HTML as a string before the first paint: so nothing
 * from outside it. One not due hides its room; one that is moves the fixed
 * header below it.
 */
function holdRoom(key: string, cap: string, days: number) {
  const room = document.currentScript?.previousElementSibling;
  if (!(room instanceof HTMLElement)) return;
  try {
    const seen = JSON.parse(localStorage.getItem(key) ?? "{}");
    const at = typeof seen.at === "number" ? seen.at : null;
    const thisVisit = sessionStorage.getItem(key) === "1";
    const due =
      seen.done !== true &&
      (cap === "always" ||
        (cap === "session" && !thisVisit) ||
        (cap === "once" && at === null) ||
        (cap === "days" && (at === null || Date.now() - at >= days * 864e5)));
    if (!due) {
      room.hidden = true;
      return;
    }
  } catch {
    // Storage is off: it's due, as the runtime finds it.
  }
  document.documentElement.style.setProperty(
    "--site-banner-offset",
    `${room.offsetHeight}px`,
  );
}

const roomScript = (overlay: SiteOverlay) => {
  const { frequency } = overlay.settings;
  const days = frequency.cap === "days" ? frequency.days : 0;
  const key = `site-overlay:${overlay.id}`;
  return `(${holdRoom.toString()})(${JSON.stringify(key)},${JSON.stringify(frequency.cap)},${days})`;
};

export function BannerRoom({
  overlay,
  nav,
}: {
  overlay: SiteOverlay;
  nav: NavMode;
}) {
  const { id, settings } = overlay;
  const room = useRef<HTMLDivElement>(null);
  // Each page's room is its own: one given back on the last page isn't
  // given back on this one.
  useState(() => released.delete(id));
  // Decided once, as it arrives: showing it marks it seen, and its room
  // stays until it closes.
  const decided = useRef<boolean | null>(null);
  const held = useSyncExternalStore(
    subscribe,
    () => {
      decided.current ??= due(overlay);
      return decided.current && !released.has(id);
    },
    () => true,
  );
  const content = useMemo(
    () =>
      JSON.stringify(upgradeContent(withoutSitePartBlocks(overlay.content))),
    [overlay.content],
  );
  // The fixed header sits below the room while it's held; one that
  // scrolls away gives the header its place back as the page scrolls.
  const away = settings.banner.scroll === "away";
  useLayoutEffect(() => {
    const element = room.current;
    if (!held || !element) return;
    const html = document.documentElement;
    const place = () => {
      const height = element.getBoundingClientRect().height;
      html.style.setProperty(
        "--site-banner-offset",
        `${away ? Math.max(0, height - window.scrollY) : height}px`,
      );
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(element);
    if (away) window.addEventListener("scroll", place, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", place);
      html.style.removeProperty("--site-banner-offset");
    };
  }, [held, away]);
  if (!held) return null;
  const root = overlay.content.ROOT?.props as OverlayFrameProps | undefined;
  return (
    <>
      <div
        ref={room}
        inert
        aria-hidden="true"
        className="site-banner-room"
        data-overlay-room={id}
        data-phone={settings.phone}
        // Its script hides it before the first paint when it isn't due.
        suppressHydrationWarning
      >
        <OverlayShell
          settings={settings}
          title={overlay.title}
          phone={false}
          frame={{
            background: root?.background,
            color: root?.color,
            style: root?.style,
          }}
        >
          <SiteContext.Provider value={{ nav, part: true, overlay: true }}>
            <Editor resolver={resolver} enabled={false}>
              <Frame data={content} />
            </Editor>
          </SiteContext.Provider>
        </OverlayShell>
      </div>
      <script
        // biome-ignore lint/security/noDangerouslySetInnerHtml: our own script, built from the overlay's id and frequency
        dangerouslySetInnerHTML={{ __html: roomScript(overlay) }}
        // It runs from the server's HTML only; the browser's build words it
        // differently.
        suppressHydrationWarning
      />
    </>
  );
}
