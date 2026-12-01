/*
 * The site's styles as CSS (PRD 77, part B), for the live site (what was
 * published) and the editor's canvas (the draft). A server render puts it
 * in the page's head before the layer styles; the browser keeps one
 * <style> per sheet and swaps it when the styles change. Its rules weigh
 * nothing, so where it sits among the page's sheets doesn't matter.
 */
import { type SiteStyles, siteStylesCss } from "@repo/contracts";
import { createContext, useContext, useInsertionEffect, useMemo } from "react";
import { ssrContext } from "../../lib/ssr";

/** Where a server render keeps the sheet among the page's styles. */
export const siteSheetKey = "site-styles";

/** The styles the canvas or page shows, for the editor's pickers. */
export const SiteStylesContext = createContext<SiteStyles | null>(null);
export const useSiteStyles = () => useContext(SiteStylesContext);

export function SiteStylesSheet({
  styles,
}: {
  styles: SiteStyles | null | undefined;
}) {
  const css = useMemo(() => (styles ? siteStylesCss(styles) : ""), [styles]);
  const server = ssrContext();
  if (server && css) server.styles.set(siteSheetKey, css);
  useInsertionEffect(() => {
    // The server's copy is the published styles: the browser takes it over
    // when it's the same, and in the editor the draft replaces it.
    let element: HTMLStyleElement | null = null;
    for (const copy of document.querySelectorAll<HTMLStyleElement>(
      'style[data-site-styles="server"]',
    )) {
      if (!element && copy.textContent === css) element = copy;
      else copy.remove();
    }
    if (!css) return;
    if (!element) {
      element = document.createElement("style");
      element.textContent = css;
      document.head.append(element);
    }
    element.dataset.siteStyles = "";
    const own = element;
    return () => own.remove();
  }, [css]);
  return null;
}
