/*
 * Feature spotting's switch is the address (PRD 106): `?spot=1` turns it
 * on, so a link can open a page with it on and Back undoes it. Turning it
 * on or off replaces the entry and keeps the scroll and the other params.
 */
import { useRouter, useRouterState } from "@tanstack/react-router";
import { useCallback } from "react";

const on = (search: unknown) => {
  const value = (search as { spot?: unknown } | undefined)?.spot;
  return value === 1 || value === "1" || value === true;
};

export function useSpotting() {
  const spotting = useRouterState({ select: (s) => on(s.location.search) });
  const router = useRouter();
  const set = useCallback(
    (next: boolean) => {
      const { pathname, searchStr } = router.state.location;
      const params = new URLSearchParams(searchStr);
      if (next) params.set("spot", "1");
      else params.delete("spot");
      const query = params.toString();
      void router.navigate({
        href: query ? `${pathname}?${query}` : pathname,
        replace: true,
        resetScroll: false,
        viewTransition: false,
      });
    },
    [router],
  );
  return [spotting, set] as const;
}
