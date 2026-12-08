/*
 * The support bubble (PRD 140), mounted once at the router's root. This
 * part is in the app's entry, so it only decides whether the bubble shows
 * here (surface.ts) and opens it for `?support=open`; the launcher button
 * and its stylesheet load once it does, and the panel only when it first
 * opens. No stylesheet here: this is in the app's entry (see
 * store/cart/host.tsx).
 *
 * Its switches: Chat on the site comes with every public page's data, so a
 * site with it off never loads the bubble's code; Chat in the app comes
 * from `GET /api/support/me`, asked at once for someone signed in.
 */
import { supportOpenParam, supportOpenValue } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useRouter, useRouterState } from "@tanstack/react-router";
import { lazy, Suspense, useEffect } from "react";
import { createPortal } from "react-dom";
import { useHydrated } from "../../lib/ssr";
import { sessionOptions } from "../auth/queries";
import { supportMeOptions } from "./queries";
import { closeSupport, openSupport, useSupportOpen } from "./state";
import {
  appShellRouteId,
  inFrame,
  supportSurface,
  useSiteChat,
} from "./surface";

// Every page asks for it, so a navigation can cut its code short: then
// the page goes on without the bubble rather than failing as a whole.
const Launcher = lazy(() =>
  import("./launcher").catch(() => ({ default: () => null })),
);

export function SupportLauncher() {
  const hydrated = useHydrated();
  const router = useRouter();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const search = useRouterState({ select: (s) => s.location.searchStr });
  const inAppShell = useRouterState({
    select: (s) => s.matches.some((match) => match.routeId === appShellRouteId),
  });
  const session = useQuery(sessionOptions);
  const userId = session.data?.user.id ?? null;
  const surface = hydrated
    ? supportSurface({
        pathname,
        search,
        inAppShell,
        signedIn: !!userId,
        framed: inFrame(),
      })
    : null;
  const siteChat = useSiteChat();
  // In the app the switch is only in `me`, which a signed-in person may
  // ask for freely; on the site it's asked for once they reach for it.
  const me = useQuery({
    ...supportMeOptions(userId),
    enabled: surface === "app",
  });
  const on =
    surface === "site"
      ? siteChat !== undefined && siteChat && me.data?.widget.siteChat !== false
      : surface === "app"
        ? me.data?.widget.appChat === true
        : false;
  const open = useSupportOpen();
  // A page without the bubble (sign-in, the admin) leaves it closed.
  useEffect(() => {
    if (hydrated && !on && open && surface === null)
      closeSupport({ restoreFocus: false });
  }, [hydrated, on, open, surface]);
  // `?support=open` (a reply email's link, a "Talk to us" button) opens
  // it, and leaves the address as it would be without.
  const asked =
    new URLSearchParams(search).get(supportOpenParam) === supportOpenValue;
  useEffect(() => {
    if (!asked || !on) return;
    // The panel's code alongside the launcher's, not after it.
    void import("./panel");
    openSupport();
    const { pathname: path, search: query, hash } = router.history.location;
    const params = new URLSearchParams(query);
    params.delete(supportOpenParam);
    const rest = params.toString();
    router.history.replace(`${path}${rest ? `?${rest}` : ""}${hash}`);
  }, [asked, on, router]);
  if (!on || !surface) return null;
  return createPortal(
    <Suspense fallback={null}>
      <Launcher
        surface={surface}
        userId={userId}
        settled={!session.isPending}
      />
    </Suspense>,
    document.body,
  );
}
