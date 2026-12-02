/*
 * Feature spotting's switch is the address (PRD 106): `?spot=1` turns it
 * on, so a link can open a page with it on and Back undoes it. Turning it
 * on or off replaces the entry and keeps the scroll and the other params.
 *
 * Whether the site has it at all is one setting: the footer's "What's
 * built in?" (its `spotting`). Off, the footer and the Features menu show
 * no switch, and `?spot=1` turns nothing on.
 */
import type { PageContent } from "@repo/contracts";
import { useRouter, useRouterState } from "@tanstack/react-router";
import { createContext, useCallback, useContext } from "react";

const on = (search: unknown) => {
  const value = (search as { spot?: unknown } | undefined)?.spot;
  return value === 1 || value === "1" || value === true;
};

/** Whether the site's footer has Feature spotting on. */
export function footerSpotting(footer: PageContent | null | undefined) {
  return Object.values(footer ?? {}).some(
    (node) =>
      node?.type?.resolvedName === "SiteFooter" &&
      node.props?.spotting === true,
  );
}

/** The site's setting, from its footer; off where no page provides it. */
export const SpottingContext = createContext(false);
export const useSpottingAvailable = () => useContext(SpottingContext);

/** The switch that turned it on, for focus to go back to as it ends. */
let opener: HTMLElement | null = null;
export function rememberOpener(element: HTMLElement) {
  opener = element;
}
/** Focus goes back to the switch that turned it on, or the footer's. */
export function focusOpener() {
  const visible = (element: HTMLElement | null) =>
    element?.isConnected && element.getClientRects().length > 0
      ? element
      : null;
  const target =
    visible(opener) ??
    visible(document.querySelector<HTMLElement>(".site-footer .spot-switch"));
  opener = null;
  target?.focus({ preventScroll: true });
}

export function useSpotting() {
  const spotting = useRouterState({ select: (s) => on(s.location.search) });
  const router = useRouter();
  const set = useCallback(
    (next: boolean) =>
      void router.navigate({
        to: ".",
        search: ((prev: Record<string, unknown>) => ({
          ...prev,
          spot: next ? 1 : undefined,
        })) as never,
        hash: true,
        replace: true,
        resetScroll: false,
        viewTransition: false,
      }),
    [router],
  );
  return [spotting, set] as const;
}
