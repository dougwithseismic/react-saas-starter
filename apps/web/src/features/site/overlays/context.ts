import { overlayNameFromHref } from "@repo/contracts";
import {
  createContext,
  useContext,
  useEffect,
  useSyncExternalStore,
} from "react";

/**
 * The overlay a form sits in on the live site (PRD 79, part C): its answers
 * name the overlay, and sending them tells the overlay. In a preview the
 * form sends nothing.
 */
export type OverlayForm = {
  id: string;
  preview: boolean;
  /** The page the overlay goes to once it's sent, over the form's own. */
  goesTo: string | null;
  onSubmitted: () => void;
};

export const OverlayFormContext = createContext<OverlayForm | null>(null);
export const useOverlayForm = () => useContext(OverlayFormContext);

/* Opening one before the overlay code is up --------------------------- */

/**
 * A request to open an overlay by name: a click on a link to it, or the
 * developer call (`window.site.overlays.open("newsletter")`, or a
 * `site:open-overlay` event). The overlay code loads after the page, and
 * only when something asks for an overlay; a request made before it's up
 * waits here and is handed to it as it lands, so a link clicked early
 * opens as from any click: no hash in the address, and focus back on the
 * link when it closes.
 */
export type OverlaySummons = {
  name: string;
  trigger: "click" | "api";
  link: HTMLAnchorElement | null;
};
let opener: ((summons: OverlaySummons) => void) | null = null;
const queue: OverlaySummons[] = [];
let wanted = false;
const listeners = new Set<() => void>();

/** Opens an overlay by name now, or once the overlay code is up. */
export function summonOverlay(summons: OverlaySummons) {
  if (opener) return opener(summons);
  queue.push(summons);
  if (wanted) return;
  wanted = true;
  for (const listener of listeners) listener();
}

/** Whether something asked for an overlay, so the overlay code must load. */
export function useOverlaysWanted() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => wanted,
    () => false,
  );
}

/**
 * The overlay code is up: requests are its own from now on, and those
 * made while it loaded come now. Returns how to hand them back.
 */
export function connectOverlayRuntime(open: (summons: OverlaySummons) => void) {
  opener = open;
  for (const summons of queue.splice(0))
    if (!summons.link || summons.link.isConnected) open(summons);
  return () => {
    if (opener === open) opener = null;
  };
}

type SiteApi = { overlays?: { open: (name: string) => void } };
const openEvent = "site:open-overlay";

/**
 * Clicks on links to overlays while the overlay code is still loading (or
 * not loaded: a page that carries none can still link one), and the
 * developer call and event. Installed by the site page.
 */
export function useOverlayRequests() {
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (opener || event.button !== 0) return;
      const link = (event.target as Element | null)?.closest?.("a[href]");
      if (!(link instanceof HTMLAnchorElement)) return;
      const name = overlayNameFromHref(link.getAttribute("href") ?? "");
      if (!name) return;
      event.preventDefault();
      summonOverlay({ name, trigger: "click", link });
    };
    const fromEvent = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      const name =
        typeof detail === "string"
          ? detail
          : (detail as { name?: unknown } | null)?.name;
      if (typeof name === "string" && name)
        summonOverlay({ name, trigger: "api", link: null });
    };
    const host = window as unknown as { site?: SiteApi };
    host.site ??= {};
    const site = host.site;
    const api = {
      open: (name: string) => {
        if (typeof name === "string" && name)
          summonOverlay({ name, trigger: "api", link: null });
      },
    };
    site.overlays = api;
    document.addEventListener("click", onClick);
    window.addEventListener(openEvent, fromEvent);
    return () => {
      document.removeEventListener("click", onClick);
      window.removeEventListener(openEvent, fromEvent);
      if (site.overlays === api) delete site.overlays;
    };
  }, []);
}
