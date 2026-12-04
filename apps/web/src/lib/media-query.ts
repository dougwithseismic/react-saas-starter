import { useCallback, useSyncExternalStore } from "react";

/**
 * Whether a media query matches, kept current; false on the server and in
 * hydration. `orWhen` is read along with it, for what a query can't ask
 * (iOS says a home-screen app is one only in `navigator.standalone`).
 */
export function useMediaQuery(query: string, orWhen?: () => boolean) {
  const subscribe = useCallback(
    (change: () => void) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", change);
      return () => media.removeEventListener("change", change);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches || (orWhen?.() ?? false),
    () => false,
  );
}
