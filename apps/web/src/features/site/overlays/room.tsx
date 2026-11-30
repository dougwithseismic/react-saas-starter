/*
 * The room a top banner that makes room takes (PRD 88), kept from the
 * server's first paint so the page doesn't jump when it arrives: only for
 * one set to open as the page opens and nothing else. The server draws
 * the banner in the page's flow, unseen and out of reach, above the
 * header: its height is the room. A line of script right after it reads
 * this browser's storage before the first paint: a banner not due this
 * visit (how often it shows, or the site's quiet time) takes no room, and
 * the fixed header moves below one that is. The runtime weighs the banner
 * with the page's other overlays, by priority, and opens it over its room,
 * or gives the room back when another opens first or it won't show; it
 * also goes as the banner closes.
 */
import { Editor, Frame } from "@craftjs/core";
import {
  type NavMode,
  type OverlaySiteRules,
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
import { visitKeys, visitTimeout } from "../../../lib/visit";
import { SiteContext } from "../kit/editable";
import { upgradeContent } from "../primitives";
import { resolver } from "../resolver";
import { due, quietKey, quietLets, seenKey } from "./seen";
import { type OverlayFrameProps, OverlayShell } from "./shell";
import "./overlays.css";

/**
 * The overlay a page keeps a room for: a top banner that makes room, set
 * to open on it as the page opens and by nothing else (one that waits for
 * a delay, a scroll or anything else gets no room, and moves the page as
 * it arrives). Not one whose rule asks more than the page (the server has
 * decided that): who the visitor is, where they're from or what they've
 * done is known only once the page is up.
 */
export function overlayRoomOn(overlays: SiteOverlay[]) {
  return (
    overlays.find(
      (overlay) =>
        overlay.targeted &&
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

type RoomArgs = {
  /** This overlay's record in storage (seen.ts). */
  key: string;
  cap: string;
  days: number;
  stop: string;
  closes: number;
  wait: number;
  /** The site's quiet time, and when an overlay last opened by itself. */
  quiet: OverlaySiteRules["quiet"];
  minutes: number;
  quietKey: string;
  /** The visit (lib/visit.ts) and how long it lasts without a page view. */
  visitKey: string;
  timeout: number;
};

/**
 * Whether this browser shows it on this visit (the rules in seen.ts:
 * how often it shows, and quiet time), run in the server's HTML as a
 * string before the first paint: so nothing from outside it. One not due
 * hides its room; one that is moves the fixed header below it.
 */
function holdRoom(args: RoomArgs) {
  const room = document.currentScript?.previousElementSibling;
  if (!(room instanceof HTMLElement)) return;
  try {
    const now = Date.now();
    const read = (key: string) => {
      try {
        const value = JSON.parse(localStorage.getItem(key) ?? "null");
        return value && typeof value === "object" ? value : {};
      } catch {
        return {};
      }
    };
    // The visit under way; none when the last ran out, as this page then
    // starts one.
    const visit = read(args.visitKey);
    const current =
      typeof visit.lastActive === "number" &&
      now - visit.lastActive < args.timeout
        ? visit.id
        : null;
    const seen = read(args.key);
    const last = read(args.quietKey);
    const at = typeof seen.at === "number" ? seen.at : null;
    const thisVisit = current != null && seen.visit === current;
    const closed = typeof seen.closes === "number" ? seen.closes : 0;
    const quiet =
      args.quiet === "visit"
        ? current != null && last.visit === current
        : args.quiet === "minutes" &&
          typeof last.at === "number" &&
          now - last.at < args.minutes * 6e4;
    const due =
      !quiet &&
      !(args.stop !== "never" && seen.done === true) &&
      !(args.stop === "acted" && (seen.acted === true || seen.done === true)) &&
      !(args.closes > 0 && closed >= args.closes) &&
      !(
        args.wait > 0 &&
        typeof seen.closedAt === "number" &&
        now - seen.closedAt < args.wait * 864e5
      ) &&
      (args.cap === "always" ||
        (args.cap === "session" && !thisVisit) ||
        (args.cap === "once" && at === null) ||
        (args.cap === "days" &&
          (at === null || now - at >= args.days * 864e5)));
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

/** The script that decides a banner's room before the first paint. */
export function roomScript(overlay: SiteOverlay, rules?: OverlaySiteRules) {
  const { frequency } = overlay.settings;
  const args: RoomArgs = {
    key: seenKey(overlay.id),
    cap: frequency.cap,
    days: frequency.cap === "days" ? frequency.days : 0,
    stop: frequency.stopWhen,
    closes: frequency.closes ?? 0,
    wait: frequency.closeWait ?? 0,
    quiet: rules?.quiet ?? "off",
    minutes: rules?.minutes ?? 0,
    quietKey,
    visitKey: visitKeys.visit,
    timeout: visitTimeout,
  };
  // Safe inside a <script>: nothing in it closes the tag.
  const json = JSON.stringify(args).replace(/</g, "\\u003c");
  return `(${holdRoom.toString()})(${json})`;
}

export function BannerRoom({
  overlay,
  nav,
  rules,
}: {
  overlay: SiteOverlay;
  nav: NavMode;
  /** The site-wide rules: quiet time can say no too. */
  rules?: OverlaySiteRules;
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
      decided.current ??= due(overlay) && quietLets(rules);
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
        dangerouslySetInnerHTML={{ __html: roomScript(overlay, rules) }}
        // It runs from the server's HTML only; the browser's build words it
        // differently.
        suppressHydrationWarning
      />
    </>
  );
}
