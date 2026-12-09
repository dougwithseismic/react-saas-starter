/*
 * The room a top banner that makes room takes (PRD 88), kept from the
 * server's first paint so the page doesn't jump when it arrives: only for
 * one set to open as the page opens and nothing else. The server draws
 * the banner in the page's flow, unseen and out of reach, above the
 * header: its height is the room. A line of script right after it reads
 * this browser's storage before the first paint: a banner not due this
 * visit (how often it shows; quiet time leaves banners be) takes no room,
 * and the fixed header moves below one that is. The runtime opens it over
 * its room, or gives the room back when another banner opens first or it
 * won't show; it also goes as the banner closes. Opened over it, the room
 * lets its copy go and keeps its height, so the banner is drawn once.
 */
import { Editor, Frame } from "@craftjs/core";
import {
  type NavMode,
  overlayConditionsOf,
  overlayOpensOnlyOnLoad,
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
import { visitorResolver } from "../visitor-resolver";
import { roomScript } from "./room-script";
import { due } from "./seen";
import { type OverlayFrameProps, OverlayShell } from "./shell";
import "./overlays.css";

/**
 * The overlay a page keeps a room for: a top banner that makes room, set
 * to open on it as the page opens and by nothing else (one that waits for
 * a delay, a scroll or anything else gets no room, and moves the page as
 * it arrives). Not one whose rule asks more than the page (the server has
 * decided that): who the visitor is, where they're from or what they've
 * done is known only once the page is up. Not a paused one, which doesn't
 * open by itself.
 */
export function overlayRoomOn(overlays: SiteOverlay[]) {
  return (
    overlays.find(
      (overlay) =>
        overlay.targeted &&
        !overlay.settings.paused &&
        overlayOpensOnlyOnLoad(overlay.settings) &&
        overlayPushesPage(overlay.settings) &&
        overlayConditionsOf(overlay.settings.audience).every(
          (condition) => condition.type === "page",
        ),
    ) ?? null
  );
}

/* Whether the room is still held: the runtime gives it back. ------------ */

const released = new Set<string>();
/** Opened over their rooms: each room keeps only its height. */
const adopted = new Set<string>();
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
const roomOf = (id: string) =>
  document.querySelector<HTMLElement>(
    `[data-overlay-room="${CSS.escape(id)}"]:not([hidden])`,
  );
/** Whether the page holds a room for it now, so it needs no other. */
export const bannerRoomHeld = (id: string) => !released.has(id) && !!roomOf(id);

/**
 * The runtime opened it over its room: the banner is drawn once, there.
 * The room lets its copy go and keeps only its height, which follows the
 * open banner's (its layout size, never its entrance's transform) until
 * it closes. Returns how to stop following.
 */
export function adoptBannerRoom(id: string, banner: HTMLElement) {
  const room = roomOf(id);
  if (!room) return () => {};
  room.style.height = `${room.getBoundingClientRect().height}px`;
  adopted.add(id);
  for (const listener of listeners) listener();
  const sizes = new ResizeObserver(([entry]) => {
    const height = entry?.borderBoxSize?.[0]?.blockSize;
    if (height !== undefined) room.style.height = `${height}px`;
  });
  sizes.observe(banner);
  return () => sizes.disconnect();
}

/**
 * Moves the fixed header below a top banner. The offset is on the root,
 * where every element inherits it, so each write restyles the whole page:
 * it's written only when it changes, measured as the room's script
 * measures it (room-script.ts), so the room taking over from the script
 * and the banner opening over its room write nothing new.
 */
function setBannerOffset(height: number) {
  const { style } = document.documentElement;
  const value = `${height}px`;
  if (style.getPropertyValue("--site-banner-offset") !== value)
    style.setProperty("--site-banner-offset", value);
}

/**
 * Follows a banner's height, and keeps the fixed header below a top one
 * (`offset`). One that scrolls away gives the header its place back as
 * the page scrolls: measured only when its size changes, never on scroll,
 * and written at most once a frame, only when the offset changes.
 */
export function followBanner(
  element: HTMLElement,
  { away, offset }: { away: boolean; offset: boolean },
  onHeight?: (height: number) => void,
) {
  let height = 0;
  let frame = 0;
  const place = () => {
    frame = 0;
    if (offset)
      setBannerOffset(away ? Math.max(0, height - window.scrollY) : height);
  };
  const measure = () => {
    height = element.getBoundingClientRect().height;
    onHeight?.(height);
    place();
  };
  measure();
  const observer = new ResizeObserver(measure);
  observer.observe(element);
  const onScroll = () => {
    frame ||= window.requestAnimationFrame(place);
  };
  if (away && offset)
    window.addEventListener("scroll", onScroll, { passive: true });
  return {
    stop() {
      observer.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.cancelAnimationFrame(frame);
    },
  };
}

export function BannerRoom({
  overlay,
  nav,
}: {
  overlay: SiteOverlay;
  nav: NavMode;
}) {
  const { id, settings } = overlay;
  const room = useRef<HTMLDivElement>(null);
  // Each page's room is its own: one given back (or opened over) on the
  // last page isn't on this one.
  useState(() => {
    released.delete(id);
    adopted.delete(id);
  });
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
  // Opened over it: the banner is drawn there, and this keeps its height.
  const open = useSyncExternalStore(
    subscribe,
    () => adopted.has(id),
    () => false,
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
    const follow = followBanner(element, { away, offset: true });
    return () => {
      follow.stop();
      document.documentElement.style.removeProperty("--site-banner-offset");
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
        {!open && (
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
              <Editor resolver={visitorResolver} enabled={false}>
                <Frame data={content} />
              </Editor>
            </SiteContext.Provider>
          </OverlayShell>
        )}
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
