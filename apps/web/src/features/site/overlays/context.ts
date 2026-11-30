import { overlayNameFromHref } from "@repo/contracts";
import { createContext, useContext, useEffect } from "react";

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

// The overlay code loads after the page. A click on an overlay's link in
// between is held here and handed to it as it lands, so the overlay opens
// as from any click: no hash in the address, and focus back on the link
// when it closes.
let runtimeReady = false;
let heldLink: HTMLAnchorElement | null = null;

/**
 * Holds clicks on links to these overlays, the ones the page carries, while
 * the overlay code is still loading.
 */
export function useHeldOverlayLinks(names: readonly string[]) {
  const key = names.join("\n");
  useEffect(() => {
    if (!key) return;
    const carried = new Set(key.split("\n"));
    const onClick = (event: MouseEvent) => {
      if (runtimeReady || event.button !== 0) return;
      const link = (event.target as Element | null)?.closest?.("a[href]");
      if (!(link instanceof HTMLAnchorElement)) return;
      const name = overlayNameFromHref(link.getAttribute("href") ?? "");
      if (!name || !carried.has(name)) return;
      event.preventDefault();
      heldLink = link;
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [key]);
}

/**
 * The overlay code is up: clicks are its own from now on, until `release`.
 * Returns the link clicked while it loaded, if any.
 */
export function takeHeldOverlayLink() {
  runtimeReady = true;
  const link = heldLink;
  heldLink = null;
  return link?.isConnected ? link : null;
}

/** The overlay code is gone (another page): clicks are held again. */
export function releaseOverlayLinks() {
  runtimeReady = false;
}
