/*
 * The support bubble (PRD 140), mounted once at the router's root. This
 * part is in the app's entry, so it only decides whether the bubble shows
 * here (surface.ts) and opens it for `?support=open`; the launcher button
 * and its stylesheet load once it does, and the panel only when it first
 * opens. No stylesheet here: this is in the app's entry (see
 * store/cart/host.tsx).
 *
 * Its switches: Chat on the site and Which pages come with every public
 * page's data, so a site with it off, or a page it leaves out, never loads
 * the bubble's code; Chat in the app comes from `GET /api/support/me`,
 * asked at once for someone signed in.
 */
import {
  supportChatParam,
  supportOpenParam,
  supportOpenValue,
  supportRateForParam,
  supportRateParam,
  supportRatingScoreSchema,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useRouter, useRouterState } from "@tanstack/react-router";
import { lazy, Suspense, useEffect } from "react";
import { createPortal } from "react-dom";
import { useHydrated } from "../../lib/ssr";
import { sessionOptions } from "../auth/queries";
import { useHelloArrivals } from "./hello";
import { supportMeOptions } from "./queries";
import { pickRating } from "./rating-pick";
import { closeSupport, linkChat, openSupport, useSupportOpen } from "./state";
import {
  appShellRouteId,
  inFrame,
  siteShows,
  supportSurface,
  useSitePlacement,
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
  const chatPage = useRouterState({
    select: (s) => s.matches.some((match) => match.staticData.supportChat),
  });
  const session = useQuery(sessionOptions);
  const userId = session.data?.user.id ?? null;
  const surface = hydrated
    ? supportSurface({
        pathname,
        search,
        inAppShell,
        chatPage,
        signedIn: !!userId,
        framed: inFrame(),
      })
    : null;
  const placement = useSitePlacement();
  // In the app the switch is only in `me`, which a signed-in person may
  // ask for freely; on the site it's asked for once they reach for it.
  const me = useQuery({
    ...supportMeOptions(userId),
    enabled: surface === "app",
  });
  // On the site: the page's own data says, and `me`, once it's been asked,
  // has the latest word (an admin may have changed it since the page came).
  const on =
    surface === "site"
      ? placement !== undefined &&
        siteShows(placement, pathname) &&
        (!me.data || siteShows(me.data.widget, pathname))
      : surface === "app"
        ? me.data?.widget.appChat === true
        : false;
  // A hello from Admin → Live (PRD 141, part B), taken where it shows.
  useHelloArrivals(hydrated && on && surface !== null, userId);
  const open = useSupportOpen();
  // A page without the bubble (sign-in, the admin, a site page Which pages
  // leaves out) leaves it closed, so it doesn't open again by itself, and
  // take focus, on the next page that has it. Not while the site page's
  // data that says is still loading.
  const away =
    surface === null || (surface === "site" && placement !== undefined);
  useEffect(() => {
    if (hydrated && !on && open && away) closeSupport({ restoreFocus: false });
  }, [hydrated, on, open, away]);
  // `?support=open` (a reply email's link, a "Talk to us" button) opens
  // it, and leaves the address as it would be without.
  const asked =
    new URLSearchParams(search).get(supportOpenParam) === supportOpenValue;
  useEffect(() => {
    if (!asked || !on) return;
    // The panel's code alongside the launcher's, not after it.
    void import("./panel");
    const { pathname: path, search: query, hash } = router.history.location;
    const params = new URLSearchParams(query);
    // A rating email's answer, picked in the panel and sent from there.
    const rate = supportRatingScoreSchema.safeParse(
      params.get(supportRateParam),
    );
    if (rate.success)
      pickRating(rate.data, params.get(supportRateForParam) || null);
    // A reply email's link opens the conversation it's about.
    const chat = params.get(supportChatParam);
    if (chat && /^[0-9a-f-]{36}$/i.test(chat)) linkChat(chat);
    openSupport();
    params.delete(supportOpenParam);
    params.delete(supportChatParam);
    params.delete(supportRateParam);
    params.delete(supportRateForParam);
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
