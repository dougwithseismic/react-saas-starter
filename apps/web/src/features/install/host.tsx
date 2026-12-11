/*
 * The installed app's parts (PRD 102, part D), drawn once for the whole app
 * from the router's root, for a signed-in member on a phone: opened from
 * the home screen, the tab bar; in the phone's browser, the "Add to home
 * screen" prompt once they've come back a few times. Each loads its code,
 * and its stylesheet, only when it shows: no stylesheet here, as this is
 * in the app's entry (see store/cart/host.tsx).
 */
import { useQuery } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import { Suspense } from "react";
import { Optional } from "../../components/optional";
import { isEmbeddedFrame } from "../../lib/embed-frame";
import { lazyOptional } from "../../lib/lazy";
import { useMediaQuery } from "../../lib/media-query";
import { sessionOptions } from "../auth/queries";
import { isStandalone, phoneQuery } from "./device";

const TabBar = lazyOptional(() => import("./tab-bar"));
const InstallPrompt = lazyOptional(() => import("./install-prompt"));

const standaloneQuery = "(display-mode: standalone)";

export function InstallHost() {
  const session = useQuery(sessionOptions);
  const phone = useMediaQuery(phoneQuery);
  const standalone = useMediaQuery(standaloneQuery, isStandalone);
  // Admin's own screens keep their room.
  const admin = useRouterState({
    select: (state) => state.location.pathname.startsWith("/admin"),
  });
  // Never mount install/PWA chrome inside an embedded preview iframe (PRD 161).
  if (isEmbeddedFrame() || !session.data?.user || !phone || admin) return null;
  return (
    <Optional>
      <Suspense fallback={null}>
        {standalone ? <TabBar /> : <InstallPrompt />}
      </Suspense>
    </Optional>
  );
}
